export type GamePhase =
  | 'lobby'
  | 'countdown'
  | 'choosing'
  | 'drawing'
  | 'roundEnd'
  | 'gameEnd';

export type BrushTool = 'pen' | 'eraser' | 'fill';

export interface GameSettings {
  rounds: number;
  drawTime: number;
  wordChoices: number;
  customWords: string[];
  onlyCustomWords: boolean;
  hintsEnabled: boolean;
  maxPlayers: number;
  isPublic: boolean;
}

export interface PlayerPublic {
  id: string;
  nickname: string;
  avatar: number;
  score: number;
  isHost: boolean;
  isDrawing: boolean;
  hasGuessed: boolean;
  connected: boolean;
  isTyping: boolean;
}

export interface StrokePoint {
  x: number;
  y: number;
}

export interface StrokeStart {
  tool: BrushTool;
  color: string;
  size: number;
  x: number;
  y: number;
}

export interface StrokeMove {
  x: number;
  y: number;
}

export interface FillAction {
  x: number;
  y: number;
  color: string;
}

export interface ChatMessage {
  id: string;
  type: 'chat' | 'system' | 'guess' | 'close';
  playerId?: string;
  nickname?: string;
  text: string;
  timestamp: number;
}

export interface RoomListItem {
  code: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  inProgress: boolean;
  settings: Pick<GameSettings, 'rounds' | 'drawTime' | 'maxPlayers'>;
}

export interface WordChoicePayload {
  words: string[];
  drawerId: string;
  round: number;
  totalRounds: number;
}

export interface DrawingStatePublic {
  phase: GamePhase;
  round: number;
  totalRounds: number;
  drawerId: string | null;
  wordHint: string;
  wordLength: number;
  timeLeft: number;
  players: PlayerPublic[];
  settings: GameSettings;
  code: string;
  isPublic: boolean;
}

export interface RoundEndPayload {
  word: string;
  scores: { id: string; nickname: string; delta: number; score: number }[];
  reason: 'guessed' | 'timeout' | 'skip';
}

export interface GameEndPayload {
  rankings: { id: string; nickname: string; score: number; avatar: number }[];
}

export const DEFAULT_SETTINGS: GameSettings = {
  rounds: 3,
  drawTime: 80,
  wordChoices: 3,
  customWords: [],
  onlyCustomWords: false,
  hintsEnabled: true,
  maxPlayers: 8,
  isPublic: true,
};

export const BRUSH_COLORS = [
  '#000000',
  '#ffffff',
  '#c1c1c1',
  '#ef130b',
  '#ff7100',
  '#ffe400',
  '#00cc00',
  '#00b2ff',
  '#231fd3',
  '#a300ba',
  '#d37caa',
  '#a0522d',
];

export const BRUSH_SIZES = [2, 6, 12, 24, 40];

export const CANVAS_WIDTH = 800;
export const CANVAS_HEIGHT = 600;
