import {
  BRUSH_COLORS,
  BRUSH_SIZES,
  DEFAULT_SETTINGS,
  type BrushTool,
  type ChatMessage,
  type DrawingStatePublic,
  type GameSettings,
  type RoomListItem,
} from '@shared/types';
import { DrawingCanvas } from './canvas/DrawingCanvas';
import { sfx } from './audio/sounds';
import { AVATAR_COUNT, avatarDataUrl } from './avatars';
import { brandLogo, icons } from './icons';
import { createSocket, type GameSocket } from './net/socket';

type View = 'home' | 'game';

export class App {
  private root: HTMLElement;
  private socket: GameSocket;
  private view: View = 'home';
  private nickname = localStorage.getItem('dp_nick') || '';
  private avatar = Number(localStorage.getItem('dp_avatar') || 0);
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private rooms: RoomListItem[] = [];
  private state: DrawingStatePublic | null = null;
  private myId = '';
  private secretWord = '';
  private wordHint = '';
  private timeLeft = 0;
  private chat: ChatMessage[] = [];
  private canvas: DrawingCanvas | null = null;
  private typingPlayers = new Set<string>();
  private typingTimer: ReturnType<typeof setTimeout> | null = null;
  private overlayMode: 'none' | 'countdown' | 'choose' | 'roundEnd' | 'gameEnd' | 'waiting' = 'none';
  private countdownVal = 0;
  private chooseWords: string[] = [];
  private roundEndData: { word: string; scores: { nickname: string; delta: number; score: number }[]; reason: string } | null = null;
  private gameEndData: { id: string; nickname: string; score: number; avatar: number }[] | null = null;
  private joinCode = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.socket = createSocket();
    this.bindSocket();
    this.render();
  }

  private bindSocket(): void {
    this.socket.on('connect', () => {
      this.myId = this.socket.id ?? '';
    });

    this.socket.on('lobby:list', (rooms) => {
      this.rooms = rooms;
      if (this.view === 'home') this.render();
    });

    this.socket.on('room:joined', (state) => {
      this.state = state;
      this.view = 'game';
      this.chat = [];
      this.secretWord = '';
      this.wordHint = state.wordHint;
      this.overlayMode = state.phase === 'lobby' ? 'none' : this.overlayMode;
      sfx.join();
      this.render();
    });

    this.socket.on('room:error', (message) => {
      this.showError(message);
      sfx.leave();
      if (message.includes('kicked') || message.includes('Kicked')) {
        this.leaveToHome();
      }
    });

    this.socket.on('room:state', (state) => {
      const prevPhase = this.state?.phase;
      this.state = state;
      this.wordHint = state.wordHint || this.wordHint;
      this.timeLeft = state.timeLeft;

      if (state.phase === 'lobby') {
        this.overlayMode = 'none';
        this.secretWord = '';
        this.canvas?.setEnabled(false);
        this.canvas?.applyClear();
      } else if (state.phase === 'choosing') {
        this.overlayMode = this.myId === state.drawerId ? 'choose' : 'waiting';
      } else if (state.phase === 'drawing') {
        this.overlayMode = 'none';
        this.canvas?.setEnabled(this.myId === state.drawerId);
      } else if (state.phase === 'roundEnd') {
        this.canvas?.setEnabled(false);
      } else if (state.phase === 'gameEnd') {
        this.canvas?.setEnabled(false);
      }

      if (prevPhase !== state.phase && state.phase === 'drawing') {
        sfx.roundStart();
      }
      this.patchGameUI();
    });

    this.socket.on('game:countdown', (seconds) => {
      this.overlayMode = 'countdown';
      this.countdownVal = seconds;
      sfx.countdown();
      this.patchGameUI();
    });

    this.socket.on('game:chooseWord', (payload) => {
      this.chooseWords = payload.words;
      this.overlayMode = payload.words.length > 0 ? 'choose' : 'waiting';
      this.patchGameUI();
    });

    this.socket.on('game:drawing', (payload) => {
      this.wordHint = payload.wordHint;
      this.timeLeft = payload.timeLeft;
      this.secretWord = payload.secretWord ?? '';
      this.overlayMode = 'none';
      this.canvas?.applyClear();
      this.canvas?.setEnabled(this.myId === payload.drawerId);
      this.patchGameUI();
    });

    this.socket.on('game:hint', (hint) => {
      this.wordHint = hint;
      this.patchGameUI();
    });

    this.socket.on('game:timer', (t) => {
      this.timeLeft = t;
      if (t <= 10 && t > 0) sfx.tick();
      this.patchGameUI();
    });

    this.socket.on('game:roundEnd', (payload) => {
      this.overlayMode = 'roundEnd';
      this.roundEndData = payload;
      this.secretWord = '';
      this.canvas?.setEnabled(false);
      sfx.correct();
      this.patchGameUI();
    });

    this.socket.on('game:gameEnd', (payload) => {
      this.overlayMode = 'gameEnd';
      this.gameEndData = payload.rankings;
      sfx.win();
      this.patchGameUI();
    });

    this.socket.on('draw:start', (p) => this.canvas?.remoteStart(p));
    this.socket.on('draw:move', (p) => this.canvas?.remoteMove(p));
    this.socket.on('draw:end', () => this.canvas?.remoteEnd());
    this.socket.on('draw:fill', (p) => this.canvas?.remoteFill(p));
    this.socket.on('draw:clear', () => {
      this.canvas?.applyClear();
      sfx.clear();
    });
    this.socket.on('draw:undo', () => this.canvas?.applyUndo());

    this.socket.on('chat:message', (msg) => {
      this.chat.push(msg);
      if (msg.type === 'guess') sfx.correct();
      if (msg.type === 'close') sfx.close();
      this.patchChat();
    });

    this.socket.on('chat:typing', ({ playerId, isTyping }) => {
      if (isTyping) this.typingPlayers.add(playerId);
      else this.typingPlayers.delete(playerId);
      this.patchTyping();
    });

    this.socket.on('player:guessed', () => {
      sfx.correct();
    });
  }

  private leaveToHome(): void {
    this.view = 'home';
    this.state = null;
    this.chat = [];
    this.canvas?.destroy();
    this.canvas = null;
    this.overlayMode = 'none';
    this.socket.emit('lobby:list');
    this.render();
  }

  private showError(message: string): void {
    const existing = document.querySelector('.error-toast');
    existing?.remove();
    const el = document.createElement('div');
    el.className = 'error-toast';
    el.textContent = message;
    document.body.append(el);
    setTimeout(() => el.remove(), 3500);
  }

  private render(): void {
    this.canvas?.destroy();
    this.canvas = null;

    if (this.view === 'home') {
      this.root.innerHTML = `
        <div class="bg-doodles"></div>
        <div class="screen">
          <div class="brand">
            <div class="brand-logo">${brandLogo}<h1>Doodle Party</h1></div>
            <p>Draw. Guess. Laugh. A skribbl-style party game.</p>
          </div>
          <div class="home-grid">
            <section class="panel" id="join-panel"></section>
            <section class="panel" id="rooms-panel"></section>
          </div>
          <p class="footer-note">Create a private room with a code, or jump into a public lobby.</p>
        </div>
      `;
      this.renderJoinPanel();
      this.renderRoomsPanel();
      return;
    }

    this.root.innerHTML = `
      <div class="bg-doodles"></div>
      <div class="game-screen" id="game-root"></div>
    `;
    this.renderGame();
  }

  private renderJoinPanel(): void {
    const panel = this.root.querySelector('#join-panel')!;
    panel.innerHTML = `
      <h2>Play</h2>
      <div class="field">
        <label>Nickname</label>
        <input id="nick" maxlength="16" placeholder="Your name" value="${escapeAttr(this.nickname)}" />
      </div>
      <div class="field">
        <label>Avatar</label>
        <div class="avatar-picker" id="avatars"></div>
      </div>
      <div class="field">
        <label>Room code (optional)</label>
        <input id="code" maxlength="6" placeholder="e.g. AB12" value="${escapeAttr(this.joinCode)}" style="text-transform:uppercase" />
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" id="btn-join">Join Room</button>
        <button class="btn btn-secondary" id="btn-create">Create Room</button>
      </div>
      <div id="create-settings" style="margin-top:16px;display:none"></div>
    `;

    const avatars = panel.querySelector('#avatars')!;
    for (let i = 0; i < AVATAR_COUNT; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `avatar-opt${i === this.avatar ? ' selected' : ''}`;
      btn.innerHTML = `<img src="${avatarDataUrl(i)}" alt="Avatar ${i + 1}" />`;
      btn.addEventListener('click', () => {
        this.avatar = i;
        localStorage.setItem('dp_avatar', String(i));
        sfx.click();
        this.renderJoinPanel();
      });
      avatars.append(btn);
    }

    const nick = panel.querySelector<HTMLInputElement>('#nick')!;
    const code = panel.querySelector<HTMLInputElement>('#code')!;
    nick.addEventListener('input', () => {
      this.nickname = nick.value;
      localStorage.setItem('dp_nick', this.nickname);
    });
    code.addEventListener('input', () => {
      this.joinCode = code.value.toUpperCase();
    });

    panel.querySelector('#btn-join')!.addEventListener('click', () => {
      if (!this.ensureNick()) return;
      sfx.click();
      if (this.joinCode.trim()) {
        this.socket.emit('room:join', {
          code: this.joinCode.trim(),
          nickname: this.nickname,
          avatar: this.avatar,
        });
      } else {
        // Join first public room or create
        const open = this.rooms.find((r) => r.players < r.maxPlayers);
        if (open) {
          this.socket.emit('room:join', {
            code: open.code,
            nickname: this.nickname,
            avatar: this.avatar,
          });
        } else {
          this.showCreateSettings(true);
        }
      }
    });

    panel.querySelector('#btn-create')!.addEventListener('click', () => {
      if (!this.ensureNick()) return;
      sfx.click();
      this.showCreateSettings(true);
    });
  }

  private showCreateSettings(visible: boolean): void {
    const box = this.root.querySelector<HTMLElement>('#create-settings');
    if (!box) return;
    if (!visible) {
      box.style.display = 'none';
      return;
    }
    box.style.display = 'block';
    box.innerHTML = `
      <h2>Room Settings</h2>
      <div class="settings-grid">
        <div class="field">
          <label>Rounds</label>
          <input type="number" id="s-rounds" min="1" max="10" value="${this.settings.rounds}" />
        </div>
        <div class="field">
          <label>Draw time (sec)</label>
          <input type="number" id="s-time" min="30" max="180" value="${this.settings.drawTime}" />
        </div>
        <div class="field">
          <label>Word choices</label>
          <input type="number" id="s-choices" min="2" max="5" value="${this.settings.wordChoices}" />
        </div>
        <div class="field">
          <label>Max players</label>
          <input type="number" id="s-max" min="2" max="12" value="${this.settings.maxPlayers}" />
        </div>
        <div class="field full">
          <label>Custom words (comma separated)</label>
          <textarea id="s-custom" rows="2" placeholder="unicorn, spaceship, pizza...">${this.settings.customWords.join(', ')}</textarea>
        </div>
        <div class="field">
          <label class="toggle"><input type="checkbox" id="s-public" ${this.settings.isPublic ? 'checked' : ''}/> Public lobby</label>
        </div>
        <div class="field">
          <label class="toggle"><input type="checkbox" id="s-hints" ${this.settings.hintsEnabled ? 'checked' : ''}/> Word hints</label>
        </div>
        <div class="field full">
          <label class="toggle"><input type="checkbox" id="s-only" ${this.settings.onlyCustomWords ? 'checked' : ''}/> Only custom words</label>
        </div>
      </div>
      <div class="btn-row">
        <button class="btn btn-success" id="btn-create-go">Create &amp; Enter</button>
      </div>
    `;

    box.querySelector('#btn-create-go')!.addEventListener('click', () => {
      this.readSettingsFrom(box);
      sfx.click();
      this.socket.emit('room:create', {
        nickname: this.nickname,
        avatar: this.avatar,
        settings: this.settings,
      });
    });
  }

  private readSettingsFrom(el: ParentNode): void {
    const num = (id: string, fallback: number) => {
      const v = Number((el.querySelector(`#${id}`) as HTMLInputElement)?.value);
      return Number.isFinite(v) ? v : fallback;
    };
    this.settings = {
      ...this.settings,
      rounds: num('s-rounds', 3),
      drawTime: num('s-time', 80),
      wordChoices: num('s-choices', 3),
      maxPlayers: num('s-max', 8),
      customWords: ((el.querySelector('#s-custom') as HTMLTextAreaElement)?.value || '')
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean),
      isPublic: (el.querySelector('#s-public') as HTMLInputElement)?.checked ?? true,
      hintsEnabled: (el.querySelector('#s-hints') as HTMLInputElement)?.checked ?? true,
      onlyCustomWords: (el.querySelector('#s-only') as HTMLInputElement)?.checked ?? false,
    };
  }

  private renderRoomsPanel(): void {
    const panel = this.root.querySelector('#rooms-panel')!;
    panel.innerHTML = `
      <h2>Public Rooms</h2>
      <div class="room-list" id="room-list"></div>
      <div class="btn-row">
        <button class="btn btn-warn" id="btn-refresh">Refresh</button>
      </div>
    `;
    const list = panel.querySelector('#room-list')!;
    if (this.rooms.length === 0) {
      list.innerHTML = `<p class="room-meta">No public rooms open — create one!</p>`;
    } else {
      for (const room of this.rooms) {
        const item = document.createElement('div');
        item.className = 'room-item';
        item.innerHTML = `
          <div>
            <strong>${escapeHtml(room.code)}</strong>
            <div class="room-meta">Host: ${escapeHtml(room.hostName)} · ${room.settings.rounds} rounds · ${room.settings.drawTime}s</div>
          </div>
          <div>
            <div class="room-meta" style="text-align:right;margin-bottom:4px">${room.players}/${room.maxPlayers}</div>
            <button class="btn btn-primary" style="padding:8px 12px;font-size:0.9rem">Join</button>
          </div>
        `;
        item.querySelector('button')!.addEventListener('click', () => {
          if (!this.ensureNick()) return;
          sfx.click();
          this.socket.emit('room:join', {
            code: room.code,
            nickname: this.nickname,
            avatar: this.avatar,
          });
        });
        list.append(item);
      }
    }
    panel.querySelector('#btn-refresh')!.addEventListener('click', () => {
      sfx.click();
      this.socket.emit('lobby:list');
    });
  }

  private ensureNick(): boolean {
    const nick = this.nickname.trim();
    if (!nick) {
      this.showError('Enter a nickname first!');
      return false;
    }
    this.nickname = nick;
    localStorage.setItem('dp_nick', nick);
    return true;
  }

  private renderGame(): void {
    const root = this.root.querySelector('#game-root')!;
    if (!this.state) return;

    root.innerHTML = `
      <div class="top-bar">
        <div class="timer-ring" id="timer">--</div>
        <div class="word-display">
          <div class="round-label" id="round-label">Lobby</div>
          <div class="hint" id="word-hint">Waiting to start…</div>
        </div>
        <div class="room-code-badge">
          <span>Room</span>
          <strong id="room-code">${escapeHtml(this.state.code)}</strong>
        </div>
      </div>
      <div class="game-body">
        <aside class="players-panel">
          <div class="panel-title">Players</div>
          <div class="player-list" id="player-list"></div>
        </aside>
        <div class="center-col">
          <div class="canvas-panel" id="canvas-panel">
            <div id="canvas-host"></div>
            <div id="overlay-host"></div>
          </div>
          <div class="tools" id="tools"></div>
          <div id="lobby-box"></div>
        </div>
        <aside class="chat-panel">
          <div class="panel-title">Chat</div>
          <div class="chat-messages" id="chat-messages"></div>
          <div class="typing-bar" id="typing-bar"></div>
          <form class="chat-form" id="chat-form">
            <input id="chat-input" maxlength="200" placeholder="Type your guess…" autocomplete="off" />
            <button type="submit" title="Send">${icons.send}</button>
          </form>
        </aside>
      </div>
    `;

    this.canvas = new DrawingCanvas(root.querySelector('#canvas-host')!, {
      onStrokeStart: (s) => this.socket.emit('draw:start', s),
      onStrokeMove: (p) => this.socket.emit('draw:move', p),
      onStrokeEnd: () => this.socket.emit('draw:end'),
      onFill: (f) => this.socket.emit('draw:fill', f),
      onClear: () => this.socket.emit('draw:clear'),
      onUndo: () => this.socket.emit('draw:undo'),
    });

    this.buildTools();
    this.bindChat();
    this.patchGameUI();
  }

  private buildTools(): void {
    const tools = this.root.querySelector('#tools');
    if (!tools) return;

    const toolList: { id: BrushTool | 'clear' | 'undo'; icon: string; title: string }[] = [
      { id: 'pen', icon: icons.pen, title: 'Pen' },
      { id: 'eraser', icon: icons.eraser, title: 'Eraser' },
      { id: 'fill', icon: icons.fill, title: 'Fill' },
      { id: 'undo', icon: icons.undo, title: 'Undo' },
      { id: 'clear', icon: icons.clear, title: 'Clear' },
    ];

    tools.innerHTML = `
      <div class="tool-group" id="tool-btns"></div>
      <div class="color-swatches" id="colors"></div>
      <div class="size-dots" id="sizes"></div>
    `;

    const btns = tools.querySelector('#tool-btns')!;
    for (const t of toolList) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tool-btn';
      b.title = t.title;
      b.dataset.tool = t.id;
      b.innerHTML = t.icon;
      b.addEventListener('click', () => {
        sfx.click();
        if (t.id === 'clear') {
          this.canvas?.clearLocal(true);
          return;
        }
        if (t.id === 'undo') {
          this.canvas?.undoLocal(true);
          return;
        }
        this.canvas?.setTool(t.id);
        this.syncToolUI();
      });
      btns.append(b);
    }

    const colors = tools.querySelector('#colors')!;
    for (const c of BRUSH_COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.dataset.color = c;
      b.addEventListener('click', () => {
        this.canvas?.setColor(c);
        if (this.canvas?.getTool() === 'eraser') this.canvas.setTool('pen');
        sfx.click();
        this.syncToolUI();
      });
      colors.append(b);
    }

    const sizes = tools.querySelector('#sizes')!;
    for (const s of BRUSH_SIZES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'size-dot';
      b.dataset.size = String(s);
      const px = Math.max(6, Math.min(28, s));
      b.style.width = `${px}px`;
      b.style.height = `${px}px`;
      b.addEventListener('click', () => {
        this.canvas?.setSize(s);
        sfx.click();
        this.syncToolUI();
      });
      sizes.append(b);
    }

    this.syncToolUI();
  }

  private syncToolUI(): void {
    const tools = this.root.querySelector('#tools');
    if (!tools || !this.canvas) return;
    const tool = this.canvas.getTool();
    const color = this.canvas.getColor();
    const size = this.canvas.getSize();

    tools.querySelectorAll<HTMLElement>('.tool-btn').forEach((b) => {
      const id = b.dataset.tool;
      b.classList.toggle('active', id === tool);
    });
    tools.querySelectorAll<HTMLElement>('.swatch').forEach((b) => {
      b.classList.toggle('active', b.dataset.color === color);
    });
    tools.querySelectorAll<HTMLElement>('.size-dot').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.size) === size);
    });
  }

  private bindChat(): void {
    const form = this.root.querySelector<HTMLFormElement>('#chat-form');
    const input = this.root.querySelector<HTMLInputElement>('#chat-input');
    if (!form || !input) return;

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      this.socket.emit('chat:message', text);
      this.socket.emit('chat:typing', false);
      input.value = '';
    });

    input.addEventListener('input', () => {
      this.socket.emit('chat:typing', true);
      if (this.typingTimer) clearTimeout(this.typingTimer);
      this.typingTimer = setTimeout(() => this.socket.emit('chat:typing', false), 2000);
    });
  }

  private patchGameUI(): void {
    if (this.view !== 'game' || !this.state) return;

    const timer = this.root.querySelector('#timer');
    const hint = this.root.querySelector('#word-hint');
    const roundLabel = this.root.querySelector('#round-label');
    const tools = this.root.querySelector('#tools');
    const isDrawer = this.myId === this.state.drawerId;
    const drawing = this.state.phase === 'drawing';

    if (timer) {
      const t = this.state.phase === 'drawing' ? this.timeLeft : '--';
      timer.textContent = String(t);
      timer.classList.toggle('urgent', drawing && this.timeLeft <= 10);
    }

    if (roundLabel) {
      if (this.state.phase === 'lobby') roundLabel.textContent = 'Lobby';
      else if (this.state.phase === 'gameEnd') roundLabel.textContent = 'Game Over';
      else roundLabel.textContent = `Round ${this.state.round} / ${this.state.totalRounds}`;
    }

    if (hint) {
      if (this.state.phase === 'drawing') {
        if (isDrawer && this.secretWord) {
          hint.className = 'hint secret';
          hint.textContent = this.secretWord;
        } else {
          hint.className = 'hint';
          hint.textContent = this.wordHint || '_ '.repeat(this.state.wordLength).trim();
        }
      } else if (this.state.phase === 'choosing') {
        hint.className = 'hint';
        hint.textContent = isDrawer ? 'Choose a word!' : 'Drawer is choosing…';
      } else if (this.state.phase === 'countdown') {
        hint.textContent = 'Get ready!';
      } else if (this.state.phase === 'roundEnd') {
        hint.textContent = this.roundEndData ? `Word: ${this.roundEndData.word}` : '';
      } else if (this.state.phase === 'gameEnd') {
        hint.textContent = 'Final scores!';
      } else {
        hint.textContent = 'Waiting to start…';
      }
    }

    if (tools) {
      tools.classList.toggle('disabled', !(drawing && isDrawer));
    }

    this.canvas?.setEnabled(drawing && isDrawer);
    this.renderPlayers();
    this.renderLobbyBox();
    this.renderOverlay();
    this.patchChat();
    this.patchTyping();
  }

  private renderPlayers(): void {
    const list = this.root.querySelector('#player-list');
    if (!list || !this.state) return;
    const meHost = this.state.players.find((p) => p.id === this.myId)?.isHost;

    list.innerHTML = this.state.players
      .map((p) => {
        const classes = [
          'player-row',
          p.isDrawing ? 'drawing' : '',
          p.hasGuessed ? 'guessed' : '',
          p.id === this.myId ? 'me' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const kick =
          meHost && !p.isHost && this.state!.phase === 'lobby'
            ? `<button class="kick-btn" data-kick="${p.id}" title="Kick">×</button>`
            : '';
        return `
          <div class="${classes}">
            <img src="${avatarDataUrl(p.avatar)}" alt="" />
            <div class="player-info">
              <div class="name">${escapeHtml(p.nickname)}${p.id === this.myId ? ' (you)' : ''}</div>
              <div class="score">${p.score} pts</div>
            </div>
            <div class="player-badges">
              ${p.isHost ? '<span class="badge-host">Host</span>' : ''}
              ${p.isDrawing ? '<span class="badge-draw">Drawing</span>' : ''}
              ${p.isTyping ? '<span class="badge-type">…</span>' : ''}
              ${kick}
            </div>
          </div>
        `;
      })
      .join('');

    list.querySelectorAll<HTMLButtonElement>('[data-kick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.click();
        this.socket.emit('room:kick', btn.dataset.kick!);
      });
    });
  }

  private renderLobbyBox(): void {
    const box = this.root.querySelector('#lobby-box');
    if (!box || !this.state) return;

    if (this.state.phase !== 'lobby' && this.state.phase !== 'gameEnd') {
      box.innerHTML = '';
      return;
    }

    const me = this.state.players.find((p) => p.id === this.myId);
    const isHost = !!me?.isHost;

    if (this.state.phase === 'gameEnd') {
      box.innerHTML = `
        <div class="panel" style="margin-top:4px">
          <div class="waiting-banner">Game finished!</div>
          <div class="lobby-actions">
            ${isHost ? '<button class="btn btn-success" id="btn-again">Play Again</button>' : '<p class="room-meta">Waiting for host…</p>'}
            <button class="btn btn-danger" id="btn-leave">Leave</button>
          </div>
        </div>
      `;
      box.querySelector('#btn-again')?.addEventListener('click', () => {
        sfx.click();
        this.socket.emit('game:playAgain');
      });
      box.querySelector('#btn-leave')?.addEventListener('click', () => {
        sfx.click();
        this.socket.emit('room:leave');
        this.leaveToHome();
      });
      return;
    }

    box.innerHTML = `
      <div class="panel" style="margin-top:4px">
        <h2 style="margin-top:0">Lobby · ${escapeHtml(this.state.code)}</h2>
        ${
          isHost
            ? `
          <div class="settings-grid" id="live-settings">
            <div class="field"><label>Rounds</label><input type="number" id="ls-rounds" min="1" max="10" value="${this.state.settings.rounds}" /></div>
            <div class="field"><label>Draw time</label><input type="number" id="ls-time" min="30" max="180" value="${this.state.settings.drawTime}" /></div>
            <div class="field"><label>Word choices</label><input type="number" id="ls-choices" min="2" max="5" value="${this.state.settings.wordChoices}" /></div>
            <div class="field"><label>Max players</label><input type="number" id="ls-max" min="2" max="12" value="${this.state.settings.maxPlayers}" /></div>
            <div class="field full"><label>Custom words</label><textarea id="ls-custom" rows="2">${this.state.settings.customWords.join(', ')}</textarea></div>
            <div class="field"><label class="toggle"><input type="checkbox" id="ls-public" ${this.state.settings.isPublic ? 'checked' : ''}/> Public</label></div>
            <div class="field"><label class="toggle"><input type="checkbox" id="ls-hints" ${this.state.settings.hintsEnabled ? 'checked' : ''}/> Hints</label></div>
            <div class="field full"><label class="toggle"><input type="checkbox" id="ls-only" ${this.state.settings.onlyCustomWords ? 'checked' : ''}/> Only custom words</label></div>
          </div>
          <div class="lobby-actions">
            <button class="btn btn-success" id="btn-start">Start Game</button>
            <button class="btn btn-danger" id="btn-leave">Leave</button>
          </div>
        `
            : `
          <p class="waiting-banner">Waiting for host to start…</p>
          <div class="lobby-actions">
            <button class="btn btn-danger" id="btn-leave">Leave</button>
          </div>
        `
        }
      </div>
    `;

    if (isHost) {
      const apply = () => {
        const root = box.querySelector('#live-settings')!;
        this.socket.emit('room:settings', {
          rounds: Number((root.querySelector('#ls-rounds') as HTMLInputElement).value),
          drawTime: Number((root.querySelector('#ls-time') as HTMLInputElement).value),
          wordChoices: Number((root.querySelector('#ls-choices') as HTMLInputElement).value),
          maxPlayers: Number((root.querySelector('#ls-max') as HTMLInputElement).value),
          customWords: ((root.querySelector('#ls-custom') as HTMLTextAreaElement).value || '')
            .split(',')
            .map((w) => w.trim())
            .filter(Boolean),
          isPublic: (root.querySelector('#ls-public') as HTMLInputElement).checked,
          hintsEnabled: (root.querySelector('#ls-hints') as HTMLInputElement).checked,
          onlyCustomWords: (root.querySelector('#ls-only') as HTMLInputElement).checked,
        });
      };
      box.querySelector('#live-settings')?.addEventListener('change', apply);
      box.querySelector('#btn-start')?.addEventListener('click', () => {
        sfx.click();
        this.socket.emit('game:start');
      });
    }

    box.querySelector('#btn-leave')?.addEventListener('click', () => {
      sfx.click();
      this.socket.emit('room:leave');
      this.leaveToHome();
    });
  }

  private renderOverlay(): void {
    const host = this.root.querySelector('#overlay-host');
    if (!host) return;

    if (this.overlayMode === 'none') {
      host.innerHTML = '';
      return;
    }

    if (this.overlayMode === 'countdown') {
      host.innerHTML = `<div class="overlay"><div class="countdown-num">${this.countdownVal}</div></div>`;
      return;
    }

    if (this.overlayMode === 'waiting') {
      host.innerHTML = `
        <div class="overlay">
          <div class="overlay-card">
            <h3>Choosing a word…</h3>
            <p>The drawer is picking from three words.</p>
          </div>
        </div>`;
      return;
    }

    if (this.overlayMode === 'choose') {
      host.innerHTML = `
        <div class="overlay">
          <div class="overlay-card">
            <h3>Choose a word!</h3>
            <p>You have 15 seconds</p>
            <div class="word-choices" id="word-choices"></div>
          </div>
        </div>`;
      const wrap = host.querySelector('#word-choices')!;
      for (const w of this.chooseWords) {
        const b = document.createElement('button');
        b.className = 'btn btn-primary';
        b.textContent = w;
        b.addEventListener('click', () => {
          sfx.click();
          this.socket.emit('game:chooseWord', w);
          this.overlayMode = 'none';
          this.patchGameUI();
        });
        wrap.append(b);
      }
      return;
    }

    if (this.overlayMode === 'roundEnd' && this.roundEndData) {
      const rows = this.roundEndData.scores
        .map(
          (s) =>
            `<li><span>${escapeHtml(s.nickname)}</span><span style="margin-left:auto">${s.delta > 0 ? '+' : ''}${s.delta} → ${s.score}</span></li>`,
        )
        .join('');
      host.innerHTML = `
        <div class="overlay">
          <div class="overlay-card">
            <h3>Round over!</h3>
            <p>The word was <strong>${escapeHtml(this.roundEndData.word)}</strong></p>
            <ul class="leaderboard">${rows}</ul>
          </div>
        </div>`;
      return;
    }

    if (this.overlayMode === 'gameEnd' && this.gameEndData) {
      const rows = this.gameEndData
        .map(
          (s, i) =>
            `<li><span class="rank">#${i + 1}</span><img src="${avatarDataUrl(s.avatar)}" alt=""/><span>${escapeHtml(s.nickname)}</span><span style="margin-left:auto">${s.score} pts</span></li>`,
        )
        .join('');
      const winner = this.gameEndData[0];
      host.innerHTML = `
        <div class="overlay">
          <div class="overlay-card">
            <h3>${escapeHtml(winner?.nickname ?? 'Someone')} wins!</h3>
            <p>Final leaderboard</p>
            <ul class="leaderboard">${rows}</ul>
          </div>
        </div>`;
    }
  }

  private patchChat(): void {
    const box = this.root.querySelector('#chat-messages');
    if (!box) return;
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
    box.innerHTML = this.chat
      .slice(-200)
      .map((m) => {
        if (m.type === 'system' || m.type === 'close') {
          return `<div class="chat-line ${m.type}">${escapeHtml(m.text)}</div>`;
        }
        if (m.type === 'guess') {
          return `<div class="chat-line guess">${escapeHtml(m.text)}</div>`;
        }
        return `<div class="chat-line"><span class="who">${escapeHtml(m.nickname ?? '')}:</span> ${escapeHtml(m.text)}</div>`;
      })
      .join('');
    if (atBottom) box.scrollTop = box.scrollHeight;
  }

  private patchTyping(): void {
    const bar = this.root.querySelector('#typing-bar');
    if (!bar || !this.state) return;
    const names = this.state.players
      .filter((p) => this.typingPlayers.has(p.id) && p.id !== this.myId)
      .map((p) => p.nickname);
    bar.textContent = names.length
      ? `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} typing…`
      : '';
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/'/g, '&#39;');
}
