import express from "express";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import {
  addDemoBots,
  addPlayer,
  bossSpecial,
  botAnswer,
  createGame,
  healTeammate,
  makeRoomCode,
  markDisconnected,
  nextQuestion,
  playAgain,
  publicState,
  rallyClass,
  reconnectPlayer,
  resolveRound,
  setQuestions,
  setTimer,
  startGame,
  submitAnswer,
} from "./game.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === "production";

const rooms = new Map();
const createHits = new Map();

function rateLimit(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const rec = createHits.get(ip) || [];
  const recent = rec.filter((t) => now - t < windowMs);
  if (recent.length >= 20) return false;
  recent.push(now);
  createHits.set(ip, recent);
  return true;
}

function getRoom(code) {
  return rooms.get(String(code || "").toUpperCase());
}

function emitError(socket, error) {
  socket.emit("error_message", { message: error?.message || "Something went wrong." });
}

function broadcast(io, game) {
  const room = io.sockets.adapter.rooms.get(`room:${game.code}`);
  if (!room) return;
  for (const id of room) {
    const sock = io.sockets.sockets.get(id);
    if (!sock) continue;
    sock.emit("state", publicState(game, sock.data.viewer || { role: "student" }));
  }
}

function scheduleBots(io, game) {
  if (game.phase !== "question") return;
  for (const player of game.players.filter((p) => p.bot)) {
    const delay = 1200 + Math.floor(Math.random() * 5000);
    setTimeout(() => {
      const live = rooms.get(game.code);
      if (!live || live.phase !== "question") return;
      try {
        botAnswer(live, live.players.find((p) => p.id === player.id));
        broadcast(io, live);
        maybeAutoResolve(io, live);
      } catch {
        /* bot already answered or round closed */
      }
    }, delay);
  }
}

function maybeAutoResolve(io, game) {
  if (game.phase !== "question") return;
  const humans = game.players.filter((p) => !p.bot);
  const everyone = game.players.length > 0 && game.players.every((p) => game.answers[p.id] !== undefined);
  if (everyone && humans.length + game.players.filter((p) => p.bot).length > 0) {
    // Wait for the host to resolve unless every player, including bots, has answered
    // and the host enabled auto-resolve. Classroom default: host still controls reveal.
  }
}

function armRoomTimer(io, game) {
  if (game._timer) clearTimeout(game._timer);
  if (!game.timerEnabled || game.phase !== "question" || !game.roundEndsAt) return;
  const wait = Math.max(0, game.roundEndsAt - Date.now());
  game._timer = setTimeout(() => {
    const live = rooms.get(game.code);
    if (!live || live.phase !== "question") return;
    try {
      resolveRound(live);
      broadcast(io, live);
    } catch {
      /* already resolved */
    }
  }, wait + 50);
}

const app = express();
app.disable("x-powered-by");
app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: true },
  pingInterval: 10000,
  pingTimeout: 20000,
});

io.on("connection", (socket) => {
  socket.data.viewer = { role: "guest" };

  socket.on("host:create", () => {
    try {
      const ip = socket.handshake.address || "unknown";
      if (!rateLimit(ip)) throw new Error("Too many rooms created. Wait a minute.");
      const code = makeRoomCode(rooms);
      const hostToken = `host_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      const game = createGame({ code, hostToken });
      rooms.set(code, game);
      socket.join(`room:${code}`);
      socket.data.viewer = { role: "host", code };
      socket.data.hostToken = hostToken;
      socket.emit("hosted", { code, hostToken });
      socket.emit("state", publicState(game, { role: "host" }));
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:rejoin", ({ code, hostToken }) => {
    try {
      const game = getRoom(code);
      if (!game || game.hostToken !== hostToken) throw new Error("Host session expired.");
      socket.join(`room:${game.code}`);
      socket.data.viewer = { role: "host", code: game.code };
      socket.data.hostToken = hostToken;
      socket.emit("hosted", { code: game.code, hostToken });
      socket.emit("state", publicState(game, { role: "host" }));
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("student:join", ({ code, name, role }) => {
    try {
      const game = getRoom(code);
      if (!game) throw new Error("Room not found. Check the 4-letter code.");
      const player = addPlayer(game, { name, role });
      socket.join(`room:${game.code}`);
      socket.data.viewer = { role: "student", playerId: player.id, code: game.code };
      socket.data.playerId = player.id;
      socket.emit("joined", {
        code: game.code,
        playerId: player.id,
        token: player.token,
        name: player.name,
        role: player.role,
      });
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("student:rejoin", ({ code, playerId, token }) => {
    try {
      const game = getRoom(code);
      if (!game) throw new Error("Room not found.");
      const player = reconnectPlayer(game, playerId, token);
      socket.join(`room:${game.code}`);
      socket.data.viewer = { role: "student", playerId: player.id, code: game.code };
      socket.data.playerId = player.id;
      socket.emit("joined", {
        code: game.code,
        playerId: player.id,
        token: player.token,
        name: player.name,
        role: player.role,
      });
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  function requireHost() {
    const code = socket.data.viewer?.code;
    const game = getRoom(code);
    if (!game || socket.data.viewer?.role !== "host" || socket.data.hostToken !== game.hostToken) {
      throw new Error("Host controls only.");
    }
    return game;
  }

  function requireStudent() {
    const code = socket.data.viewer?.code;
    const game = getRoom(code);
    const playerId = socket.data.playerId;
    if (!game || !playerId) throw new Error("Join a room first.");
    return { game, playerId };
  }

  socket.on("host:start", () => {
    try {
      const game = requireHost();
      startGame(game);
      broadcast(io, game);
      scheduleBots(io, game);
      armRoomTimer(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:resolve", () => {
    try {
      const game = requireHost();
      resolveRound(game);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:next", () => {
    try {
      const game = requireHost();
      nextQuestion(game);
      broadcast(io, game);
      if (game.phase === "question") {
        scheduleBots(io, game);
        armRoomTimer(io, game);
      }
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:special", () => {
    try {
      const game = requireHost();
      bossSpecial(game);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:rally", () => {
    try {
      const game = requireHost();
      rallyClass(game);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:bots", ({ count } = {}) => {
    try {
      const game = requireHost();
      addDemoBots(game, count || 5);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:questions", ({ questions }) => {
    try {
      const game = requireHost();
      setQuestions(game, questions);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:timer", (payload) => {
    try {
      const game = requireHost();
      setTimer(game, payload || {});
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("host:playAgain", () => {
    try {
      const game = requireHost();
      playAgain(game);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("student:answer", ({ choice }) => {
    try {
      const { game, playerId } = requireStudent();
      submitAnswer(game, playerId, choice);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("student:heal", ({ targetId }) => {
    try {
      const { game, playerId } = requireStudent();
      healTeammate(game, playerId, targetId);
      broadcast(io, game);
    } catch (error) {
      emitError(socket, error);
    }
  });

  socket.on("disconnect", () => {
    const code = socket.data.viewer?.code;
    const game = getRoom(code);
    if (!game) return;
    if (socket.data.playerId) {
      markDisconnected(game, socket.data.playerId);
      broadcast(io, game);
    }
  });
});

if (isProd) {
  app.use(express.static(join(root, "dist")));
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    res.sendFile(join(root, "dist", "index.html"));
  });
} else {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    root,
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Iron Leviathan listening on http://127.0.0.1:${PORT}`);
});
