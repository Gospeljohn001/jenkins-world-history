import { spawn } from "node:child_process";
import { io } from "socket.io-client";
import { setTimeout as delay } from "node:timers/promises";

const PORT = 3456;
const URL = `http://127.0.0.1:${PORT}`;

function client() {
  const socket = io(URL, { transports: ["websocket"], forceNew: true });
  socket.lastState = null;
  socket.on("state", (state) => {
    socket.lastState = state;
  });
  return socket;
}

function waitFor(socket, event, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeout);
    socket.once(event, (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

function waitState(socket, pred, timeout = 6000) {
  return new Promise((resolve, reject) => {
    if (socket.lastState && pred(socket.lastState)) {
      resolve(socket.lastState);
      return;
    }
    const t = setTimeout(() => reject(new Error("Timeout waiting for state")), timeout);
    const onState = (state) => {
      if (pred(state)) {
        clearTimeout(t);
        socket.off("state", onState);
        resolve(state);
      }
    };
    socket.on("state", onState);
  });
}

async function main() {
  const server = spawn("node", ["server/index.js"], {
    env: { ...process.env, PORT: String(PORT), NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let ready = false;
  let stderr = "";
  server.stdout.on("data", (buf) => {
    if (String(buf).includes("listening")) ready = true;
  });
  server.stderr.on("data", (buf) => {
    stderr += String(buf);
  });
  const start = Date.now();
  while (!ready && Date.now() - start < 8000) await delay(50);
  if (!ready) throw new Error(`Server failed to start. ${stderr}`);

  const host = client();
  await waitFor(host, "connect");
  host.emit("host:create");
  const hosted = await waitFor(host, "hosted");
  await waitState(host, (s) => s.code === hosted.code);

  const students = [];
  for (const [name, role] of [
    ["Maya", "medic"],
    ["Luis", "historian"],
    ["Asha", "revolutionary"],
  ]) {
    const s = client();
    await waitFor(s, "connect");
    s.emit("student:join", { code: hosted.code, name, role });
    const joined = await waitFor(s, "joined");
    students.push({ socket: s, joined });
  }

  await waitState(host, (s) => s.playerCount === 3);
  host.emit("host:bots", { count: 5 });
  await waitState(host, (s) => s.playerCount === 8);

  host.emit("host:timer", { enabled: false });
  host.emit("host:start");
  const qState = await waitState(host, (s) => s.phase === "question" && s.question);
  if (qState.question.answer !== undefined) {
    throw new Error("Correct answer should stay hidden until reveal.");
  }

  const studentQ = await waitState(students[0].socket, (s) => s.phase === "question" && s.you);
  if (studentQ.question.answer !== undefined) throw new Error("Correct answer leaked to student");

  students[0].socket.emit("student:answer", { choice: 0 });
  students[1].socket.emit("student:answer", { choice: 1 });
  students[2].socket.emit("student:answer", { choice: 2 });
  await waitState(host, (s) => s.answeredCount >= 3);

  host.emit("host:resolve");
  const reveal = await waitState(host, (s) => s.phase === "reveal" || s.phase === "ended");
  if (reveal.question.answer === undefined) throw new Error("Reveal missing correct answer");
  if (!reveal.roundSummary?.explanation) throw new Error("Missing explanation");

  const maya = students[0];
  maya.socket.disconnect();
  await delay(200);
  const rejoin = client();
  await waitFor(rejoin, "connect");
  rejoin.emit("student:rejoin", {
    code: maya.joined.code,
    playerId: maya.joined.playerId,
    token: maya.joined.token,
  });
  const restored = await waitFor(rejoin, "joined");
  if (restored.playerId !== maya.joined.playerId) throw new Error("Reconnect failed");
  const restoredState = await waitState(rejoin, (s) => s.you?.id === maya.joined.playerId);
  if (!restoredState.you) throw new Error("Rejoined student missing self state");

  host.emit("host:special");
  await waitState(host, (s) => s.lastEvent?.type === "special");
  host.emit("host:rally");
  await waitState(host, (s) => s.lastEvent?.type === "rally");

  if (reveal.phase === "reveal") {
    host.emit("host:next");
    await waitState(host, (s) => s.phase === "question" || s.phase === "ended");
  }

  console.log("E2E multiplayer loop passed", {
    code: hosted.code,
    players: 8,
    phase: reveal.phase,
  });

  host.close();
  rejoin.close();
  students.forEach((s) => s.socket.close());
  server.kill("SIGTERM");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
