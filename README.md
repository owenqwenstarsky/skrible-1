# Doodle Party

A skribbl.io-style multiplayer drawing & guessing game built with TypeScript, Vite, and Socket.IO.

## Features

- Public and private lobbies with room codes
- Nicknames & cartoon avatars
- Lobby chat + in-game guessing chat
- Customizable rounds, draw time, word choices, custom words, hints
- Turn-based drawing with 3-word selection
- Live synced canvas: pen, eraser, fill, sizes, colors, clear, undo
- Speed-based scoring for guessers and drawer
- Word hints, typing indicators, hidden correct guesses
- Round transitions, countdown, scoreboard, end-game leaderboard
- Inactive player kick

## Quick start

```bash
npm install
npm run dev
```

- Client: http://localhost:5173  
- Server: http://localhost:3000  

Open two browser windows, create/join a room, and play.

## Production

```bash
npm run build
npm start
```

Serves the built client from the Node server on port 3000.
