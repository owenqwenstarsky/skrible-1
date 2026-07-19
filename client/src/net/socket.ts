import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@shared/events';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createSocket(): GameSocket {
  const url = import.meta.env.PROD ? window.location.origin : '';
  return io(url, {
    autoConnect: true,
    transports: ['websocket', 'polling'],
  });
}
