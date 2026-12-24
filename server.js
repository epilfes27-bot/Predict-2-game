
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static("public"));
app.get("/health", (_, res) => res.json({ ok: true }));

const rooms = new Map();
const MOVES = ["cima", "baixo", "frente"];
const CHARACTERS = ["raio", "brutus", "sombra", "luna"];

function roomCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}
function publicState(room) {
  return {
    code: room.code,
    players: room.players.map(p => p && ({
      name: p.name, character: p.character, connected: !!p.socketId
    })),
    phase: room.phase,
    turn: room.turn,
    maxTurns: 10,
    hp: room.hp,
    attacker: room.attacker,
    submitted: room.picks.map(Boolean),
    lastResult: room.lastResult,
    winner: room.winner
  };
}
function emitState(room) {
  io.to(room.code).emit("state", publicState(room));
}
function validName(name) {
  return String(name || "").trim().slice(0, 18) || "Lutador";
}
function findPlayer(room, socketId) {
  return room.players.findIndex(p => p && p.socketId === socketId);
}
function finishTurn(room) {
  const attackPlayer = room.attacker;
  const defendPlayer = 1 - attackPlayer;
  const attackMove = room.picks[attackPlayer];
  const defendMove = room.picks[defendPlayer];
  const hit = attackMove !== defendMove;

  if (hit) room.hp[defendPlayer] = Math.max(0, room.hp[defendPlayer] - 1);

  room.lastResult = {
    turn: room.turn,
    attacker: attackPlayer,
    defender: defendPlayer,
    attackMove,
    defendMove,
    hit,
    damage: hit ? 1 : 0
  };
  room.picks = [null, null];

  if (room.hp[0] === 0 || room.hp[1] === 0 || room.turn >= 10) {
    room.phase = "finished";
    room.winner = room.hp[0] === room.hp[1] ? "draw" : (room.hp[0] > room.hp[1] ? 0 : 1);
  } else {
    room.phase = "reveal";
  }
  emitState(room);

  if (room.phase === "reveal") {
    setTimeout(() => {
      const current = rooms.get(room.code);
      if (!current || current.phase !== "reveal") return;
      current.turn += 1;
      current.attacker = 1 - current.attacker;
      current.phase = "playing";
      current.lastResult = null;
      emitState(current);
    }, 3200);
  }
}

io.on("connection", socket => {
  socket.on("create-room", ({ name }) => {
    let code = roomCode();
    while (rooms.has(code)) code = roomCode();
    const room = {
      code,
      hostId: socket.id,
      players: [
        { socketId: socket.id, name: validName(name), character: null },
        null
      ],
      phase: "lobby",
      turn: 1,
      hp: [10, 10],
      attacker: 0,
      picks: [null, null],
      lastResult: null,
      winner: null
    };
    rooms.set(code, room);
    socket.join(code);
    socket.emit("room-created", { code, playerIndex: 0 });
    emitState(room);
  });

  socket.on("join-room", ({ code, name }) => {
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return socket.emit("error-message", "Sala não encontrada. Confira o código.");
    if (room.players[1] && room.players[1].socketId) {
      return socket.emit("error-message", "Esta sala já está cheia.");
    }
    if (room.phase !== "lobby") {
      return socket.emit("error-message", "Esta partida já começou.");
    }
    room.players[1] = { socketId: socket.id, name: validName(name), character: null };
    socket.join(code);
    socket.emit("joined-room", { code, playerIndex: 1 });
    emitState(room);
  });

  socket.on("choose-character", ({ character }) => {
    const room = [...rooms.values()].find(r => findPlayer(r, socket.id) !== -1);
    if (!room || room.phase !== "lobby") return;
    if (!CHARACTERS.includes(character)) return;
    const index = findPlayer(room, socket.id);
    room.players[index].character = character;
    emitState(room);
  });

  socket.on("start-match", () => {
    const room = [...rooms.values()].find(r => r.hostId === socket.id);
    if (!room || room.phase !== "lobby") return;
    if (!room.players[1] || !room.players.every(p => p && p.character)) {
      return socket.emit("error-message", "Os dois jogadores precisam entrar e escolher um personagem.");
    }
    room.hp = [10, 10];
    room.turn = 1;
    room.attacker = Math.random() < 0.5 ? 0 : 1;
    room.picks = [null, null];
    room.phase = "playing";
    room.lastResult = null;
    room.winner = null;
    io.to(room.code).emit("coin-result", {
      face: room.attacker === 0 ? "cara" : "coroa",
      firstAttacker: room.attacker
    });
    emitState(room);
  });

  socket.on("submit-move", ({ move }) => {
    const room = [...rooms.values()].find(r => findPlayer(r, socket.id) !== -1);
    if (!room || room.phase !== "playing" || !MOVES.includes(move)) return;
    const index = findPlayer(room, socket.id);
    if (room.picks[index] !== null) return;
    room.picks[index] = move;
    socket.emit("move-locked");
    // Only the number of submitted moves is public. The selected move stays private.
    emitState(room);
    if (room.picks[0] && room.picks[1]) finishTurn(room);
  });

  socket.on("disconnect", () => {
    for (const [code, room] of rooms.entries()) {
      const index = findPlayer(room, socket.id);
      if (index !== -1) {
        room.players[index].socketId = null;
        io.to(code).emit("player-disconnected", { playerIndex: index });
        emitState(room);
        // Keep the room briefly so the remaining player sees the disconnect.
        setTimeout(() => {
          const current = rooms.get(code);
          if (current && current.players.every(p => !p || !p.socketId)) rooms.delete(code);
        }, 60000);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Duelo Online rodando na porta ${PORT}`));
