import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../../shared/src/events.js';
import {
  DEFAULT_SETTINGS,
  type ChatMessage,
  type FillAction,
  type GamePhase,
  type GameSettings,
  type PlayerPublic,
  type RoomListItem,
  type StrokeMove,
  type StrokeStart,
} from '../../shared/src/types.js';
import {
  buildHint,
  isCloseGuess,
  normalizeGuess,
  pickRandomWords,
} from '../../shared/src/words.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type ClientSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

interface Player {
  id: string;
  nickname: string;
  avatar: number;
  score: number;
  isHost: boolean;
  connected: boolean;
  isTyping: boolean;
  hasGuessed: boolean;
  lastActivity: number;
  socket: ClientSocket;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INACTIVITY_MS = 300_000;
const TYPING_TIMEOUT_MS = 2500;
const CHOOSE_WORD_MS = 15_000;
const ROUND_END_MS = 5_000;
const COUNTDOWN_MS = 3_000;

function generateCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export class Room {
  readonly code: string;
  settings: GameSettings;
  players = new Map<string, Player>();
  phase: GamePhase = 'lobby';
  round = 0;
  drawerQueue: string[] = [];
  currentDrawerId: string | null = null;
  currentWord = '';
  wordChoices: string[] = [];
  usedWords = new Set<string>();
  revealedHints = new Set<number>();
  drawStartedAt = 0;
  guessOrder: string[] = [];
  roundScoreDeltas = new Map<string, number>();
  strokeHistory: Array<
    | { type: 'stroke'; data: unknown }
    | { type: 'fill'; data: FillAction }
    | { type: 'clear' }
  > = [];

  private timer: ReturnType<typeof setInterval> | null = null;
  private phaseTimeout: ReturnType<typeof setTimeout> | null = null;
  private timeLeft = 0;
  private io: IO;
  private onEmpty: () => void;
  private onPlayerLeft: (playerId: string) => void;
  private inactivityChecker: ReturnType<typeof setInterval>;

  constructor(
    io: IO,
    host: ClientSocket,
    nickname: string,
    avatar: number,
    settings: Partial<GameSettings>,
    onEmpty: () => void,
    onPlayerLeft: (playerId: string) => void,
    code?: string,
  ) {
    this.io = io;
    this.code = code ?? generateCode();
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.onEmpty = onEmpty;
    this.onPlayerLeft = onPlayerLeft;
    this.addPlayer(host, nickname, avatar, true);
    this.inactivityChecker = setInterval(() => this.kickInactive(), 15_000);
  }

  static makeCodeUnique(existing: Set<string>): string {
    let code = generateCode();
    while (existing.has(code)) code = generateCode();
    return code;
  }

  get isPublic(): boolean {
    return this.settings.isPublic;
  }

  get playerCount(): number {
    return [...this.players.values()].filter((p) => p.connected).length;
  }

  toListItem(): RoomListItem {
    return {
      code: this.code,
      hostName: [...this.players.values()].find((p) => p.isHost)?.nickname ?? 'Host',
      players: this.playerCount,
      maxPlayers: this.settings.maxPlayers,
      inProgress: this.phase !== 'lobby' && this.phase !== 'gameEnd',
      settings: {
        rounds: this.settings.rounds,
        drawTime: this.settings.drawTime,
        maxPlayers: this.settings.maxPlayers,
      },
    };
  }

  addPlayer(socket: ClientSocket, nickname: string, avatar: number, isHost = false): boolean {
    if (this.playerCount >= this.settings.maxPlayers) return false;
    if (this.phase !== 'lobby' && this.phase !== 'gameEnd') {
      // Allow reconnect / late join only in lobby for simplicity — actually allow mid-game join as spectator-ish player
    }

    const cleanName = nickname.trim().slice(0, 16) || 'Player';
    const player: Player = {
      id: socket.id,
      nickname: cleanName,
      avatar: Math.max(0, Math.min(11, avatar | 0)),
      score: 0,
      isHost,
      connected: true,
      isTyping: false,
      hasGuessed: false,
      lastActivity: Date.now(),
      socket,
    };

    this.players.set(socket.id, player);
    socket.join(this.code);
    this.broadcastSystem(`${cleanName} joined the room!`);
    this.emitState();
    return true;
  }

  removePlayer(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player) return;

    const wasDrawer = this.currentDrawerId === playerId;
    const wasHost = player.isHost;
    this.players.delete(playerId);
    this.drawerQueue = this.drawerQueue.filter((id) => id !== playerId);
    this.onPlayerLeft(playerId);
    this.broadcastSystem(`${player.nickname} left the room.`);

    if (this.players.size === 0) {
      this.cleanup();
      this.onEmpty();
      return;
    }

    if (wasHost) {
      const next = [...this.players.values()][0];
      if (next) {
        next.isHost = true;
        this.broadcastSystem(`${next.nickname} is now the host.`);
      }
    }

    if (wasDrawer && (this.phase === 'drawing' || this.phase === 'choosing')) {
      this.endRound('skip');
    } else if (this.phase === 'drawing') {
      this.checkAllGuessed();
    }

    this.emitState();
  }

  updateSettings(playerId: string, partial: Partial<GameSettings>): void {
    const player = this.players.get(playerId);
    if (!player?.isHost || this.phase !== 'lobby') return;

    if (partial.rounds !== undefined) {
      this.settings.rounds = Math.max(1, Math.min(10, partial.rounds));
    }
    if (partial.drawTime !== undefined) {
      this.settings.drawTime = Math.max(30, Math.min(180, partial.drawTime));
    }
    if (partial.wordChoices !== undefined) {
      this.settings.wordChoices = Math.max(2, Math.min(5, partial.wordChoices));
    }
    if (partial.maxPlayers !== undefined) {
      this.settings.maxPlayers = Math.max(2, Math.min(12, partial.maxPlayers));
    }
    if (partial.customWords !== undefined) {
      this.settings.customWords = partial.customWords
        .map((w) => w.trim().toLowerCase())
        .filter((w) => w.length >= 2 && w.length <= 30)
        .slice(0, 100);
    }
    if (partial.onlyCustomWords !== undefined) {
      this.settings.onlyCustomWords = partial.onlyCustomWords;
    }
    if (partial.hintsEnabled !== undefined) {
      this.settings.hintsEnabled = partial.hintsEnabled;
    }
    if (partial.isPublic !== undefined) {
      this.settings.isPublic = partial.isPublic;
    }
    this.emitState();
  }

  kickPlayer(hostId: string, targetId: string): void {
    const host = this.players.get(hostId);
    if (!host?.isHost) return;
    const target = this.players.get(targetId);
    if (!target || target.isHost) return;
    target.socket.emit('room:error', 'You were kicked from the room.');
    target.socket.leave(this.code);
    this.removePlayer(targetId);
  }

  startGame(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player?.isHost || this.phase !== 'lobby') return;
    if (this.playerCount < 2) {
      player.socket.emit('room:error', 'Need at least 2 players to start.');
      return;
    }

    for (const p of this.players.values()) {
      p.score = 0;
      p.hasGuessed = false;
    }
    this.round = 0;
    this.usedWords.clear();
    this.beginCountdown();
  }

  private beginCountdown(): void {
    this.clearTimers();
    this.phase = 'countdown';
    this.emitState();
    let left = 3;
    this.io.to(this.code).emit('game:countdown', left);
    this.timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        this.clearTimers();
        this.startRound();
      } else {
        this.io.to(this.code).emit('game:countdown', left);
      }
    }, COUNTDOWN_MS / 3);
  }

  private startRound(): void {
    if (this.drawerQueue.length === 0) {
      this.round += 1;
      if (this.round > this.settings.rounds) {
        this.endGame();
        return;
      }
      this.drawerQueue = [...this.players.keys()].sort(() => Math.random() - 0.5);
    }

    const drawerId = this.drawerQueue.shift()!;
    if (!this.players.has(drawerId)) {
      this.startRound();
      return;
    }

    this.currentDrawerId = drawerId;
    this.currentWord = '';
    this.revealedHints.clear();
    this.guessOrder = [];
    this.roundScoreDeltas.clear();
    this.strokeHistory = [];
    for (const p of this.players.values()) {
      p.hasGuessed = false;
      p.isTyping = false;
    }

    this.phase = 'choosing';
    this.wordChoices = this.getWordChoices();
    this.emitState();

    const drawer = this.players.get(drawerId)!;
    drawer.socket.emit('game:chooseWord', {
      words: this.wordChoices,
      drawerId,
      round: this.round,
      totalRounds: this.settings.rounds,
    });

    // Others see choosing state without words
    for (const p of this.players.values()) {
      if (p.id !== drawerId) {
        p.socket.emit('game:chooseWord', {
          words: [],
          drawerId,
          round: this.round,
          totalRounds: this.settings.rounds,
        });
      }
    }

    this.phaseTimeout = setTimeout(() => {
      if (this.phase === 'choosing' && this.currentDrawerId === drawerId) {
        const auto = this.wordChoices[Math.floor(Math.random() * this.wordChoices.length)];
        this.chooseWord(drawerId, auto);
      }
    }, CHOOSE_WORD_MS);
  }

  private getWordChoices(): string[] {
    const count = this.settings.wordChoices;
    const custom = this.settings.customWords.filter((w) => !this.usedWords.has(w));
    if (this.settings.onlyCustomWords && custom.length > 0) {
      return [...custom].sort(() => Math.random() - 0.5).slice(0, count);
    }
    const fromCustom = custom.sort(() => Math.random() - 0.5).slice(0, Math.min(1, count));
    const needed = count - fromCustom.length;
    const fromDefault = pickRandomWords(needed, this.usedWords);
    return [...fromCustom, ...fromDefault].slice(0, count);
  }

  chooseWord(playerId: string, word: string): void {
    if (this.phase !== 'choosing' || playerId !== this.currentDrawerId) return;
    const chosen = word.toLowerCase().trim();
    const finalWord = this.wordChoices.find((w) => w.toLowerCase() === chosen);
    if (!finalWord) return;
    this.currentWord = finalWord;
    this.usedWords.add(finalWord.toLowerCase());
    this.clearTimers();
    this.beginDrawing();
  }

  private beginDrawing(): void {
    this.phase = 'drawing';
    this.timeLeft = this.settings.drawTime;
    this.drawStartedAt = Date.now();
    this.revealedHints.clear();
    const hint = buildHint(this.currentWord, this.revealedHints);

    for (const p of this.players.values()) {
      p.socket.emit('game:drawing', {
        drawerId: this.currentDrawerId!,
        wordHint: hint,
        wordLength: this.currentWord.replace(/ /g, '').length,
        timeLeft: this.timeLeft,
        secretWord: p.id === this.currentDrawerId ? this.currentWord : undefined,
      });
    }
    this.emitState();

    this.timer = setInterval(() => {
      this.timeLeft -= 1;
      this.io.to(this.code).emit('game:timer', this.timeLeft);

      if (this.settings.hintsEnabled) {
        this.maybeRevealHint();
      }

      if (this.timeLeft <= 0) {
        this.endRound('timeout');
      }
    }, 1000);
  }

  private maybeRevealHint(): void {
    const drawTime = this.settings.drawTime;
    const elapsed = drawTime - this.timeLeft;
    const letters = this.currentWord
      .split('')
      .map((ch, i) => ({ ch, i }))
      .filter(({ ch }) => ch !== ' ');
    const maxHints = Math.min(Math.floor(letters.length / 2), 3);
    // Reveal at 40%, 60%, 80% of draw time
    const thresholds = [0.4, 0.6, 0.8].slice(0, maxHints);
    const shouldHave = thresholds.filter((t) => elapsed / drawTime >= t).length;

    while (this.revealedHints.size < shouldHave) {
      const hidden = letters.filter(({ i }) => !this.revealedHints.has(i));
      if (hidden.length === 0) break;
      const pick = hidden[Math.floor(Math.random() * hidden.length)];
      this.revealedHints.add(pick.i);
    }

    const hint = buildHint(this.currentWord, this.revealedHints);
    this.io.to(this.code).emit('game:hint', hint);
  }

  handleChat(playerId: string, text: string): void {
    const player = this.players.get(playerId);
    if (!player || !text.trim()) return;
    player.lastActivity = Date.now();
    player.isTyping = false;

    const trimmed = text.trim().slice(0, 200);

    if (this.phase === 'drawing' && playerId !== this.currentDrawerId && !player.hasGuessed) {
      const guess = normalizeGuess(trimmed);
      const word = normalizeGuess(this.currentWord);

      if (guess === word) {
        this.handleCorrectGuess(player);
        return;
      }

      if (isCloseGuess(trimmed, this.currentWord)) {
        const msg: ChatMessage = {
          id: `${Date.now()}-${Math.random()}`,
          type: 'close',
          playerId,
          nickname: player.nickname,
          text: `${player.nickname} is close!`,
          timestamp: Date.now(),
        };
        // Only tell the guesser their message was close; others see system
        player.socket.emit('chat:message', {
          ...msg,
          type: 'chat',
          text: trimmed,
        });
        this.io.to(this.code).emit('chat:message', msg);
        return;
      }
    }

    // Hide correct-guess attempts? Normal chat for lobby / non-drawing
    if (this.phase === 'drawing' && player.hasGuessed) {
      // Guesser can still chat with other guessers privately-ish — broadcast as normal but not the word
      if (normalizeGuess(trimmed) === normalizeGuess(this.currentWord)) return;
    }

    const msg: ChatMessage = {
      id: `${Date.now()}-${Math.random()}`,
      type: this.phase === 'lobby' || this.phase === 'gameEnd' ? 'chat' : 'chat',
      playerId,
      nickname: player.nickname,
      text: trimmed,
      timestamp: Date.now(),
    };
    this.io.to(this.code).emit('chat:message', msg);
  }

  private handleCorrectGuess(player: Player): void {
    player.hasGuessed = true;
    this.guessOrder.push(player.id);

    const elapsed = (Date.now() - this.drawStartedAt) / 1000;
    const timeRatio = Math.max(0, 1 - elapsed / this.settings.drawTime);
    const placeBonus = Math.max(0, 100 - (this.guessOrder.length - 1) * 15);
    const speedBonus = Math.round(timeRatio * 100);
    const points = placeBonus + speedBonus;
    player.score += points;
    this.roundScoreDeltas.set(player.id, (this.roundScoreDeltas.get(player.id) ?? 0) + points);

    // Drawer points
    if (this.currentDrawerId) {
      const drawerPoints = Math.round(50 + timeRatio * 50);
      const drawer = this.players.get(this.currentDrawerId);
      if (drawer) {
        drawer.score += drawerPoints;
        this.roundScoreDeltas.set(
          drawer.id,
          (this.roundScoreDeltas.get(drawer.id) ?? 0) + drawerPoints,
        );
      }
    }

    // Private confirmation to guesser
    player.socket.emit('chat:message', {
      id: `${Date.now()}-g`,
      type: 'guess',
      playerId: player.id,
      nickname: player.nickname,
      text: `You guessed the word! +${points}`,
      timestamp: Date.now(),
    });

    // Public: someone guessed (not the word)
    this.io.to(this.code).emit('chat:message', {
      id: `${Date.now()}-s`,
      type: 'system',
      text: `${player.nickname} guessed the word!`,
      timestamp: Date.now(),
    });
    this.io.to(this.code).emit('player:guessed', {
      playerId: player.id,
      nickname: player.nickname,
    });
    this.emitState();
    this.checkAllGuessed();
  }

  private checkAllGuessed(): void {
    if (this.phase !== 'drawing') return;
    const guessers = [...this.players.values()].filter(
      (p) => p.connected && p.id !== this.currentDrawerId,
    );
    if (guessers.length > 0 && guessers.every((p) => p.hasGuessed)) {
      this.endRound('guessed');
    }
  }

  private endRound(reason: 'guessed' | 'timeout' | 'skip'): void {
    if (this.phase !== 'drawing' && this.phase !== 'choosing') return;
    this.clearTimers();
    this.phase = 'roundEnd';

    const scores = [...this.players.values()]
      .map((p) => ({
        id: p.id,
        nickname: p.nickname,
        delta: this.roundScoreDeltas.get(p.id) ?? 0,
        score: p.score,
      }))
      .sort((a, b) => b.score - a.score);

    this.io.to(this.code).emit('game:roundEnd', {
      word: this.currentWord || '(skipped)',
      scores,
      reason,
    });
    this.broadcastSystem(
      reason === 'skip'
        ? 'Drawer left — round skipped.'
        : `The word was "${this.currentWord}"!`,
    );
    this.emitState();

    this.phaseTimeout = setTimeout(() => {
      if (this.drawerQueue.length === 0 && this.round >= this.settings.rounds) {
        this.endGame();
      } else {
        this.startRound();
      }
    }, ROUND_END_MS);
  }

  private endGame(): void {
    this.clearTimers();
    this.phase = 'gameEnd';
    const rankings = [...this.players.values()]
      .map((p) => ({
        id: p.id,
        nickname: p.nickname,
        score: p.score,
        avatar: p.avatar,
      }))
      .sort((a, b) => b.score - a.score);

    this.io.to(this.code).emit('game:gameEnd', { rankings });
    this.emitState();
  }

  returnToLobby(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player?.isHost) return;
    if (this.phase !== 'gameEnd') return;
    this.clearTimers();
    this.phase = 'lobby';
    this.round = 0;
    this.currentDrawerId = null;
    this.currentWord = '';
    this.drawerQueue = [];
    for (const p of this.players.values()) {
      p.score = 0;
      p.hasGuessed = false;
    }
    this.emitState();
  }

  // Drawing relays
  drawStart(playerId: string, stroke: StrokeStart): void {
    if (this.phase !== 'drawing' || playerId !== this.currentDrawerId) return;
    this.touch(playerId);
    this.strokeHistory.push({ type: 'stroke', data: stroke });
    this.io.to(this.code).except(playerId).emit('draw:start', { ...stroke, playerId });
  }

  drawMove(playerId: string, point: StrokeMove): void {
    if (this.phase !== 'drawing' || playerId !== this.currentDrawerId) return;
    this.io.to(this.code).except(playerId).emit('draw:move', { ...point, playerId });
  }

  drawEnd(playerId: string): void {
    if (this.phase !== 'drawing' || playerId !== this.currentDrawerId) return;
    this.io.to(this.code).except(playerId).emit('draw:end', { playerId });
  }

  drawFill(playerId: string, fill: FillAction): void {
    if (this.phase !== 'drawing' || playerId !== this.currentDrawerId) return;
    this.touch(playerId);
    this.strokeHistory.push({ type: 'fill', data: fill });
    this.io.to(this.code).except(playerId).emit('draw:fill', { ...fill, playerId });
  }

  drawClear(playerId: string): void {
    if (this.phase !== 'drawing' || playerId !== this.currentDrawerId) return;
    this.touch(playerId);
    this.strokeHistory.push({ type: 'clear' });
    this.io.to(this.code).except(playerId).emit('draw:clear');
  }

  drawUndo(playerId: string): void {
    if (this.phase !== 'drawing' || playerId !== this.currentDrawerId) return;
    this.touch(playerId);
    this.strokeHistory.pop();
    this.io.to(this.code).except(playerId).emit('draw:undo');
  }

  setTyping(playerId: string, isTyping: boolean): void {
    const player = this.players.get(playerId);
    if (!player) return;
    player.isTyping = isTyping;
    player.lastActivity = Date.now();
    this.io.to(this.code).except(playerId).emit('chat:typing', { playerId, isTyping });
    if (isTyping) {
      setTimeout(() => {
        if (player.isTyping && Date.now() - player.lastActivity >= TYPING_TIMEOUT_MS) {
          player.isTyping = false;
          this.io.to(this.code).emit('chat:typing', { playerId, isTyping: false });
        }
      }, TYPING_TIMEOUT_MS);
    }
  }

  private touch(playerId: string): void {
    const p = this.players.get(playerId);
    if (p) p.lastActivity = Date.now();
  }

  private kickInactive(): void {
    if (this.phase !== 'lobby') return;
    const now = Date.now();
    for (const p of [...this.players.values()]) {
      if (now - p.lastActivity > INACTIVITY_MS && this.players.size > 1 && !p.isHost) {
        this.broadcastSystem(`${p.nickname} was kicked for inactivity.`);
        p.socket.emit('room:error', 'Kicked for inactivity.');
        p.socket.leave(this.code);
        this.removePlayer(p.id);
      }
    }
  }

  getPublicState(_forPlayerId?: string): import('../../shared/src/types.js').DrawingStatePublic {
    return {
      phase: this.phase,
      round: this.round,
      totalRounds: this.settings.rounds,
      drawerId: this.currentDrawerId,
      wordHint:
        this.phase === 'drawing'
          ? buildHint(this.currentWord, this.revealedHints)
          : '',
      wordLength: this.currentWord.replace(/ /g, '').length,
      timeLeft: this.timeLeft,
      players: this.getPlayersPublic(),
      settings: this.settings,
      code: this.code,
      isPublic: this.settings.isPublic,
    };
  }

  getPlayersPublic(): PlayerPublic[] {
    return [...this.players.values()]
      .map((p) => ({
        id: p.id,
        nickname: p.nickname,
        avatar: p.avatar,
        score: p.score,
        isHost: p.isHost,
        isDrawing: p.id === this.currentDrawerId && (this.phase === 'drawing' || this.phase === 'choosing'),
        hasGuessed: p.hasGuessed,
        connected: p.connected,
        isTyping: p.isTyping,
      }))
      .sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname));
  }

  emitState(): void {
    const state = this.getPublicState();
    this.io.to(this.code).emit('room:state', state);
  }

  private broadcastSystem(text: string): void {
    this.io.to(this.code).emit('chat:message', {
      id: `${Date.now()}-${Math.random()}`,
      type: 'system',
      text,
      timestamp: Date.now(),
    });
  }

  private clearTimers(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.phaseTimeout) {
      clearTimeout(this.phaseTimeout);
      this.phaseTimeout = null;
    }
  }

  cleanup(): void {
    this.clearTimers();
    clearInterval(this.inactivityChecker);
  }
}
