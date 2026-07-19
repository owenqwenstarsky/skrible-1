import type {
  ChatMessage,
  FillAction,
  GameEndPayload,
  GameSettings,
  DrawingStatePublic,
  RoomListItem,
  RoundEndPayload,
  StrokeMove,
  StrokeStart,
  WordChoicePayload,
} from './types.js';

export interface ClientToServerEvents {
  'lobby:list': () => void;
  'room:create': (payload: {
    nickname: string;
    avatar: number;
    settings: Partial<GameSettings>;
  }) => void;
  'room:join': (payload: {
    code: string;
    nickname: string;
    avatar: number;
  }) => void;
  'room:leave': () => void;
  'room:settings': (settings: Partial<GameSettings>) => void;
  'room:kick': (playerId: string) => void;
  'game:start': () => void;
  'game:playAgain': () => void;
  'game:chooseWord': (word: string) => void;
  'draw:start': (stroke: StrokeStart) => void;
  'draw:move': (point: StrokeMove) => void;
  'draw:end': () => void;
  'draw:fill': (fill: FillAction) => void;
  'draw:clear': () => void;
  'draw:undo': () => void;
  'chat:message': (text: string) => void;
  'chat:typing': (isTyping: boolean) => void;
}

export interface ServerToClientEvents {
  'lobby:list': (rooms: RoomListItem[]) => void;
  'room:joined': (state: DrawingStatePublic) => void;
  'room:error': (message: string) => void;
  'room:state': (state: DrawingStatePublic) => void;
  'game:countdown': (seconds: number) => void;
  'game:chooseWord': (payload: WordChoicePayload) => void;
  'game:drawing': (payload: {
    drawerId: string;
    wordHint: string;
    wordLength: number;
    timeLeft: number;
    secretWord?: string;
  }) => void;
  'game:hint': (wordHint: string) => void;
  'game:timer': (timeLeft: number) => void;
  'game:roundEnd': (payload: RoundEndPayload) => void;
  'game:gameEnd': (payload: GameEndPayload) => void;
  'draw:start': (payload: StrokeStart & { playerId: string }) => void;
  'draw:move': (payload: StrokeMove & { playerId: string }) => void;
  'draw:end': (payload: { playerId: string }) => void;
  'draw:fill': (payload: FillAction & { playerId: string }) => void;
  'draw:clear': () => void;
  'draw:undo': () => void;
  'chat:message': (message: ChatMessage) => void;
  'chat:typing': (payload: { playerId: string; isTyping: boolean }) => void;
  'player:guessed': (payload: { playerId: string; nickname: string }) => void;
}
