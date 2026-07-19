import express from 'express';
import { createServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../../shared/src/events.js';
import { DEFAULT_SETTINGS } from '../../shared/src/types.js';
import { Room } from './Room.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const app = express();
const httpServer = createServer(app);

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: isProd
      ? false
      : (origin, cb) => {
          // Allow localhost and LAN IPs in dev (Vite may be opened via machine IP)
          if (
            !origin ||
            /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/.test(
              origin,
            )
          ) {
            cb(null, true);
          } else {
            cb(new Error('CORS blocked'), false);
          }
        },
  },
});

const rooms = new Map<string, Room>();
const playerRoom = new Map<string, string>();

function getRoom(playerId: string): Room | undefined {
  const code = playerRoom.get(playerId);
  return code ? rooms.get(code) : undefined;
}

function publicRooms() {
  return [...rooms.values()]
    .filter((r) => r.isPublic && r.phase === 'lobby')
    .map((r) => r.toListItem())
    .sort((a, b) => b.players - a.players);
}

function broadcastLobbyList(): void {
  io.emit('lobby:list', publicRooms());
}

if (isProd) {
  const clientDist = path.resolve(__dirname, '../../client/dist');
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.send('Doodle Party server running. Start the Vite client on :5173');
  });
}

io.on('connection', (socket) => {
  socket.emit('lobby:list', publicRooms());

  socket.on('lobby:list', () => {
    socket.emit('lobby:list', publicRooms());
  });

  socket.on('room:create', ({ nickname, avatar, settings }) => {
    leaveCurrentRoom(socket.id);

    const code = Room.makeCodeUnique(new Set(rooms.keys()));
    const room = new Room(
      io,
      socket,
      nickname,
      avatar,
      { ...DEFAULT_SETTINGS, ...settings },
      () => {
        rooms.delete(code);
        broadcastLobbyList();
      },
      (playerId) => {
        playerRoom.delete(playerId);
      },
      code,
    );

    rooms.set(room.code, room);
    playerRoom.set(socket.id, room.code);
    socket.emit('room:joined', room.getPublicState(socket.id));
    broadcastLobbyList();
  });

  socket.on('room:join', ({ code, nickname, avatar }) => {
    const room = rooms.get(code.toUpperCase().trim());
    if (!room) {
      socket.emit('room:error', 'Room not found.');
      return;
    }
    if (room.playerCount >= room.settings.maxPlayers) {
      socket.emit('room:error', 'Room is full.');
      return;
    }
    if (room.phase !== 'lobby' && room.phase !== 'gameEnd') {
      socket.emit('room:error', 'Game already in progress.');
      return;
    }

    leaveCurrentRoom(socket.id);
    const ok = room.addPlayer(socket, nickname, avatar, false);
    if (!ok) {
      socket.emit('room:error', 'Could not join room.');
      return;
    }
    playerRoom.set(socket.id, room.code);
    socket.emit('room:joined', room.getPublicState(socket.id));
    broadcastLobbyList();
  });

  socket.on('room:leave', () => leaveCurrentRoom(socket.id));
  socket.on('room:settings', (settings) => getRoom(socket.id)?.updateSettings(socket.id, settings));
  socket.on('room:kick', (targetId) => getRoom(socket.id)?.kickPlayer(socket.id, targetId));
  socket.on('game:start', () => getRoom(socket.id)?.startGame(socket.id));
  socket.on('game:chooseWord', (word) => getRoom(socket.id)?.chooseWord(socket.id, word));
  socket.on('game:playAgain', () => getRoom(socket.id)?.returnToLobby(socket.id));
  socket.on('draw:start', (s) => getRoom(socket.id)?.drawStart(socket.id, s));
  socket.on('draw:move', (p) => getRoom(socket.id)?.drawMove(socket.id, p));
  socket.on('draw:end', () => getRoom(socket.id)?.drawEnd(socket.id));
  socket.on('draw:fill', (f) => getRoom(socket.id)?.drawFill(socket.id, f));
  socket.on('draw:clear', () => getRoom(socket.id)?.drawClear(socket.id));
  socket.on('draw:undo', () => getRoom(socket.id)?.drawUndo(socket.id));
  socket.on('chat:message', (text) => getRoom(socket.id)?.handleChat(socket.id, text));
  socket.on('chat:typing', (t) => getRoom(socket.id)?.setTyping(socket.id, t));

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket.id);
  });
});

function leaveCurrentRoom(playerId: string): void {
  const code = playerRoom.get(playerId);
  if (!code) return;
  const room = rooms.get(code);
  if (room) {
    room.removePlayer(playerId);
    broadcastLobbyList();
  } else {
    playerRoom.delete(playerId);
  }
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Doodle Party server listening on http://0.0.0.0:${PORT}`);
});
