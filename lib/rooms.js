import { randomBytes } from "node:crypto";
import {
  addDemoBots,
  addPlayer,
  bossSpecial,
  createGame,
  healTeammate,
  makeRoomCode,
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
  tickGame,
  touchPlayer,
} from "../server/game.js";
import { sql, withTransaction } from "./db.js";

function parseState(row) {
  const state = typeof row.state === "string" ? JSON.parse(row.state) : row.state;
  return state;
}

async function existingCodes() {
  const rows = await sql("select code from rooms");
  return new Set(rows.map((r) => r.code));
}

export async function createRoom() {
  await sql("delete from rooms where updated_at < now() - interval '12 hours'").catch(() => undefined);
  const codes = await existingCodes();
  const code = makeRoomCode(codes);
  const hostToken = `host_${randomBytes(12).toString("hex")}`;
  const game = createGame({ code, hostToken });
  await sql("insert into rooms (code, host_token, state) values ($1, $2, $3::jsonb)", [
    code,
    hostToken,
    JSON.stringify(game),
  ]);
  return { game, hostToken };
}

export async function loadRoom(code) {
  const rows = await sql("select code, host_token, state from rooms where code = $1", [
    String(code || "").toUpperCase(),
  ]);
  if (!rows[0]) return null;
  return { hostToken: rows[0].host_token, game: parseState(rows[0]) };
}

export async function updateRoom(code, mutator) {
  return withTransaction(async (tx) => {
    const rows = await tx.query("select code, host_token, state from rooms where code = $1 for update", [
      String(code || "").toUpperCase(),
    ]);
    if (!rows[0]) throw new Error("Room not found. Check the 4-letter code.");
    const game = parseState(rows[0]);
    tickGame(game);
    const result = (await mutator(game, rows[0].host_token)) || {};
    await tx.query("update rooms set state = $2::jsonb, updated_at = now() where code = $1", [
      game.code,
      JSON.stringify(game),
    ]);
    return { game, hostToken: rows[0].host_token, ...result };
  });
}

export async function readRoom(code, viewer) {
  return updateRoom(code, (game) => {
    if (viewer?.playerId) touchPlayer(game, viewer.playerId);
    return { view: publicState(game, viewer) };
  });
}

function requireHost(game, hostToken, storedToken) {
  if (!hostToken || hostToken !== storedToken || hostToken !== game.hostToken) {
    throw new Error("Host controls only.");
  }
}

function requireStudent(game, playerId, token) {
  const player = game.players.find((p) => p.id === playerId && p.token === token);
  if (!player) throw new Error("Join a room first.");
  touchPlayer(game, player.id);
  return player;
}

export async function applyOp(body) {
  const op = body?.op;
  if (op === "host:create") {
    const { game, hostToken } = await createRoom();
    return {
      hosted: { code: game.code, hostToken },
      state: publicState(game, { role: "host" }),
    };
  }

  const code = body?.code;
  if (!code) throw new Error("Missing room code.");

  if (op === "host:rejoin") {
    const loaded = await updateRoom(code, (game, stored) => {
      requireHost(game, body.hostToken, stored);
      return {};
    });
    return {
      hosted: { code: loaded.game.code, hostToken: loaded.hostToken },
      state: publicState(loaded.game, { role: "host" }),
    };
  }

  if (op === "student:join") {
    const joined = await updateRoom(code, (game) => {
      const player = addPlayer(game, { name: body.name, role: body.role });
      return {
        joined: {
          code: game.code,
          playerId: player.id,
          token: player.token,
          name: player.name,
          role: player.role,
        },
        playerId: player.id,
      };
    });
    return {
      joined: joined.joined,
      state: publicState(joined.game, { role: "student", playerId: joined.playerId }),
    };
  }

  if (op === "student:rejoin") {
    const joined = await updateRoom(code, (game) => {
      const player = reconnectPlayer(game, body.playerId, body.token);
      return {
        joined: {
          code: game.code,
          playerId: player.id,
          token: player.token,
          name: player.name,
          role: player.role,
        },
        playerId: player.id,
      };
    });
    return {
      joined: joined.joined,
      state: publicState(joined.game, { role: "student", playerId: joined.playerId }),
    };
  }

  const updated = await updateRoom(code, (game, stored) => {
    if (String(op || "").startsWith("host:")) {
      requireHost(game, body.hostToken, stored);
      if (op === "host:start") startGame(game);
      else if (op === "host:resolve") resolveRound(game);
      else if (op === "host:next") nextQuestion(game);
      else if (op === "host:special") bossSpecial(game);
      else if (op === "host:rally") rallyClass(game);
      else if (op === "host:bots") addDemoBots(game, body.count || 5);
      else if (op === "host:questions") setQuestions(game, body.questions);
      else if (op === "host:timer") setTimer(game, body);
      else if (op === "host:playAgain") playAgain(game);
      else throw new Error("Unknown host action.");
      return { viewer: { role: "host" } };
    }
    const player = requireStudent(game, body.playerId, body.token);
    if (op === "student:answer") submitAnswer(game, player.id, body.choice);
    else if (op === "student:heal") healTeammate(game, player.id, body.targetId);
    else throw new Error("Unknown student action.");
    return { viewer: { role: "student", playerId: player.id } };
  });

  return { state: publicState(updated.game, updated.viewer) };
}
