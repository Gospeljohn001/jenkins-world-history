import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const PORT = 3456;
const URL = `http://127.0.0.1:${PORT}`;

async function post(body) {
  const res = await fetch(`${URL}/api/game`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `POST failed ${res.status}`);
  return data;
}

async function getState(session) {
  const params = new URLSearchParams({ code: session.code, kind: session.kind });
  if (session.kind === "host") params.set("hostToken", session.hostToken);
  if (session.kind === "student") {
    params.set("playerId", session.playerId);
    params.set("token", session.token);
  }
  const res = await fetch(`${URL}/api/state?${params}`);
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `GET failed ${res.status}`);
  return data.state;
}

async function waitFor(fn, timeout = 8000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    last = await fn();
    if (last) return last;
    await delay(150);
  }
  throw new Error("Timeout waiting for condition");
}

async function main() {
  const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: { ...process.env, NODE_ENV: "production", PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  server.stderr.on("data", (buf) => {
    stderr += String(buf);
  });
  const start = Date.now();
  let ready = false;
  while (!ready && Date.now() - start < 20000) {
    try {
      const res = await fetch(`${URL}/api/health`);
      if (res.ok) ready = true;
    } catch {
      await delay(200);
    }
  }
  if (!ready) {
    server.kill("SIGTERM");
    throw new Error(`Server failed to start. ${stderr}`);
  }

  const hosted = await post({ op: "host:create" });
  const host = { kind: "host", code: hosted.hosted.code, hostToken: hosted.hosted.hostToken };

  const students = [];
  for (const [name, role] of [
    ["Maya", "medic"],
    ["Luis", "historian"],
    ["Asha", "revolutionary"],
  ]) {
    const joined = await post({ op: "student:join", code: host.code, name, role });
    students.push({ kind: "student", ...joined.joined });
  }

  await waitFor(async () => {
    const state = await getState(host);
    return state.playerCount === 3 ? state : null;
  });

  await post({ op: "host:bots", ...host, count: 5 });
  await post({ op: "host:timer", ...host, enabled: false });
  const lobbyStudent = await getState(students[0]);
  if (lobbyStudent.question) throw new Error("Lobby leaked the first question");

  await post({ op: "host:start", ...host });
  const qState = await waitFor(async () => {
    const state = await getState(host);
    return state.phase === "question" && state.question ? state : null;
  });
  if (qState.question.answer !== undefined) throw new Error("Correct answer should stay hidden until reveal.");

  await post({ op: "student:answer", ...students[0], choice: 0 });
  await post({ op: "student:answer", ...students[1], choice: 1 });
  await post({ op: "student:answer", ...students[2], choice: 2 });
  const locked = await getState(students[0]);
  if (locked.you.choice !== 0) throw new Error("Locked choice missing");

  await waitFor(async () => {
    const state = await getState(host);
    return state.answeredCount >= 3 ? state : null;
  });

  await post({ op: "host:resolve", ...host });
  const reveal = await waitFor(async () => {
    const state = await getState(host);
    return state.phase === "reveal" || state.phase === "ended" ? state : null;
  });
  if (reveal.question.answer === undefined) throw new Error("Reveal missing correct answer");
  if (!reveal.roundSummary?.explanation) throw new Error("Missing explanation");

  const restored = await post({
    op: "student:rejoin",
    code: students[0].code,
    playerId: students[0].playerId,
    token: students[0].token,
  });
  if (restored.joined.playerId !== students[0].playerId) throw new Error("Reconnect failed");

  await post({ op: "host:special", ...host });
  await post({ op: "host:rally", ...host });
  if (reveal.phase === "reveal") await post({ op: "host:next", ...host });

  console.log("E2E multiplayer loop passed", {
    code: host.code,
    players: 8,
    phase: reveal.phase,
  });
  server.kill("SIGTERM");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
