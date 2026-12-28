import { randomBytes } from "node:crypto";
import { DEFAULT_QUESTIONS } from "./questions.js";

export const ROLES = ["historian", "diplomat", "revolutionary", "medic"];

const ROLE_LABELS = {
  historian: "Historian",
  diplomat: "Diplomat",
  revolutionary: "Revolutionary",
  medic: "Medic",
};

const BOT_NAMES = [
  "Ada Bot",
  "Kwame Bot",
  "Mei Bot",
  "Diego Bot",
  "Priya Bot",
  "Omar Bot",
];

function uid(prefix = "id") {
  return `${prefix}_${randomBytes(6).toString("hex")}`;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function sanitizeName(name) {
  return String(name ?? "")
    .replace(/[<>&]/g, "")
    .trim()
    .slice(0, 20);
}

function cloneQuestions(list) {
  return list.map((q, i) => ({
    id: q.id || `custom_${i + 1}`,
    topic: q.topic || "Custom",
    prompt: String(q.prompt || "").trim(),
    choices: (q.choices || []).map((c) => String(c).trim()).slice(0, 4),
    answer: Number(q.answer),
    explanation: String(q.explanation || "").trim(),
  }));
}

function validateQuestions(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 40) {
    throw new Error("Provide between 1 and 40 questions.");
  }
  const cleaned = cloneQuestions(list);
  for (const q of cleaned) {
    if (q.prompt.length < 8) throw new Error("Each question needs a prompt.");
    if (q.choices.length !== 4 || q.choices.some((c) => !c)) {
      throw new Error("Each question needs four answer choices.");
    }
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) {
      throw new Error("Each question needs a correct choice A–D.");
    }
    if (q.explanation.length < 8) throw new Error("Each question needs an explanation.");
  }
  return cleaned;
}

function livingPlayers(game) {
  return game.players.filter((p) => p.hp > 0);
}

function scaleBoss(game) {
  const count = Math.max(1, game.players.length);
  const maxHp = 180 + count * 55;
  game.boss.maxHp = maxHp;
  game.boss.hp = maxHp;
  updatePhase(game);
}

function updatePhase(game) {
  const ratio = game.boss.maxHp ? game.boss.hp / game.boss.maxHp : 0;
  const next = ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3;
  if (next !== game.boss.phase) {
    game.boss.phase = next;
    game.lastEvent = { type: "phase", phase: next, at: Date.now() };
  } else {
    game.boss.phase = next;
  }
}

function currentQuestion(game) {
  return game.questions[game.questionIndex] || null;
}

function damageFor(player, correct) {
  if (!correct) return 0;
  let dmg = 12;
  if (player.role === "historian") dmg += 4;
  if (player.role === "revolutionary") dmg += Math.min(8, player.streak * 2);
  if (player.streak >= 3) dmg += 2;
  return dmg;
}

function hitTaken(player, base) {
  let dmg = base;
  if (player.role === "diplomat") dmg = Math.round(base * 0.7);
  return dmg;
}

function applyDamage(player, amount) {
  player.hp = clamp(player.hp - amount, 0, player.maxHp);
  player.downed = player.hp <= 0;
  player.lastHit = amount;
}

function applyHeal(player, amount) {
  const wasDowned = player.downed;
  player.hp = clamp(player.hp + amount, 0, player.maxHp);
  if (player.hp > 0) player.downed = false;
  player.lastHeal = amount;
  return wasDowned && !player.downed;
}

export function createGame({ code, hostToken }) {
  return {
    code,
    hostToken,
    phase: "lobby",
    outcome: null,
    createdAt: Date.now(),
    questionIndex: 0,
    questions: cloneQuestions(DEFAULT_QUESTIONS),
    timerEnabled: true,
    timerSeconds: 30,
    roundEndsAt: null,
    soundHint: true,
    players: [],
    answers: {},
    healsThisRound: {},
    boss: {
      name: "The Iron Leviathan",
      era: "1700–1900",
      hp: 400,
      maxHp: 400,
      phase: 1,
      lastAction: "idle",
    },
    lastEvent: null,
    roundSummary: null,
    stats: {
      totalDamage: 0,
      answers: 0,
      correct: 0,
      questionMisses: {},
    },
  };
}

export function addPlayer(game, { name, role, bot = false }) {
  if (game.players.length >= 40) throw new Error("This room is full.");
  const clean = sanitizeName(name);
  if (!clean) throw new Error("Enter a display name.");
  if (!ROLES.includes(role)) throw new Error("Choose a valid role.");
  let display = clean;
  let n = 2;
  while (game.players.some((p) => p.name.toLowerCase() === display.toLowerCase())) {
    display = `${clean.slice(0, 16)} ${n}`;
    n += 1;
  }
  const player = {
    id: uid("p"),
    token: uid("tok"),
    name: display,
    role,
    roleLabel: ROLE_LABELS[role],
    hp: 100,
    maxHp: 100,
    streak: 0,
    bestStreak: 0,
    damageDealt: 0,
    healsGiven: 0,
    correct: 0,
    answered: 0,
    connected: true,
    lastSeen: Date.now(),
    downed: false,
    bot,
    lastResult: null,
    lastHit: 0,
    lastHeal: 0,
  };
  game.players.push(player);
  if (game.phase === "lobby") scaleBoss(game);
  return player;
}

export function reconnectPlayer(game, playerId, token) {
  const player = game.players.find((p) => p.id === playerId && p.token === token);
  if (!player) throw new Error("Could not restore that player.");
  player.connected = true;
  player.lastSeen = Date.now();
  return player;
}

export function markDisconnected(game, playerId) {
  const player = game.players.find((p) => p.id === playerId);
  if (player && !player.bot) player.connected = false;
}

export function startGame(game) {
  if (game.players.length < 1) throw new Error("Need at least one student to start.");
  if (game.phase !== "lobby" && game.phase !== "ended") {
    throw new Error("The game is already underway.");
  }
  game.phase = "question";
  game.outcome = null;
  game.questionIndex = 0;
  game.answers = {};
  game.healsThisRound = {};
  game.roundSummary = null;
  game.stats = { totalDamage: 0, answers: 0, correct: 0, questionMisses: {} };
  for (const p of game.players) {
    p.hp = 100;
    p.streak = 0;
    p.bestStreak = 0;
    p.damageDealt = 0;
    p.healsGiven = 0;
    p.correct = 0;
    p.answered = 0;
    p.downed = false;
    p.lastResult = null;
  }
  scaleBoss(game);
  armTimer(game);
  scheduleBots(game);
  game.lastEvent = { type: "start", at: Date.now() };
}

function armTimer(game) {
  game.roundEndsAt = game.timerEnabled ? Date.now() + game.timerSeconds * 1000 : null;
}

export function submitAnswer(game, playerId, choice) {
  if (game.phase !== "question") throw new Error("Answers are closed.");
  const player = game.players.find((p) => p.id === playerId);
  if (!player) throw new Error("Player not found.");
  const idx = Number(choice);
  if (!Number.isInteger(idx) || idx < 0 || idx > 3) throw new Error("Pick A, B, C, or D.");
  if (game.answers[playerId] !== undefined) throw new Error("Answer already locked.");
  game.answers[playerId] = idx;
  return player;
}

export function resolveRound(game) {
  if (game.phase !== "question") throw new Error("No open question to resolve.");
  const q = currentQuestion(game);
  let damage = 0;
  const hits = [];
  const hurts = [];

  for (const player of game.players) {
    const choice = game.answers[player.id];
    const answered = choice !== undefined;
    const correct = answered && choice === q.answer;
    player.answered += answered ? 1 : 0;
    game.stats.answers += answered ? 1 : 0;

    if (correct) {
      player.correct += 1;
      game.stats.correct += 1;
      player.streak += 1;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      const dmg = damageFor(player, true);
      damage += dmg;
      player.damageDealt += dmg;
      if (player.downed) applyHeal(player, 40);
      player.lastResult = { correct: true, damage: dmg, taken: 0, revived: player.hp > 0 };
      hits.push({ id: player.id, name: player.name, damage: dmg });
    } else {
      player.streak = 0;
      const taken = hitTaken(player, answered ? 18 : 12);
      applyDamage(player, taken);
      player.lastResult = { correct: false, damage: 0, taken, missed: !answered };
      hurts.push({ id: player.id, name: player.name, taken });
      const key = q.id;
      game.stats.questionMisses[key] = (game.stats.questionMisses[key] || 0) + 1;
    }
  }

  game.boss.hp = clamp(game.boss.hp - damage, 0, game.boss.maxHp);
  game.stats.totalDamage += damage;
  game.boss.lastAction = damage > 0 ? "hit" : "attack";
  updatePhase(game);

  game.roundSummary = {
    questionId: q.id,
    correctIndex: q.answer,
    explanation: q.explanation,
    damage,
    hits,
    hurts,
    answered: Object.keys(game.answers).length,
  };
  game.phase = "reveal";
  game.roundEndsAt = null;
  game.healsThisRound = {};
  game.lastEvent = { type: "reveal", damage, at: Date.now() };

  if (game.boss.hp <= 0) {
    endGame(game, "victory");
  }
  return game.roundSummary;
}

function endGame(game, outcome) {
  game.phase = "ended";
  game.outcome = outcome;
  game.roundEndsAt = null;
  game.lastEvent = { type: "ended", outcome, at: Date.now() };
}

export function nextQuestion(game) {
  if (game.phase === "ended") throw new Error("The battle is over.");
  if (game.phase !== "reveal") throw new Error("Resolve the current round first.");
  if (game.boss.hp <= 0) {
    endGame(game, "victory");
    return;
  }
  if (game.questionIndex >= game.questions.length - 1) {
    endGame(game, "defeat");
    return;
  }
  game.questionIndex += 1;
  game.phase = "question";
  game.answers = {};
  game.healsThisRound = {};
  game.roundSummary = null;
  for (const p of game.players) {
    p.lastResult = null;
    p.lastHit = 0;
    p.lastHeal = 0;
  }
  game.boss.lastAction = "idle";
  armTimer(game);
  scheduleBots(game);
  game.lastEvent = { type: "question", index: game.questionIndex, at: Date.now() };
}

export function bossSpecial(game) {
  if (game.phase === "lobby" || game.phase === "ended") {
    throw new Error("Special attacks are only available during battle.");
  }
  const base = game.boss.phase === 3 ? 24 : game.boss.phase === 2 ? 18 : 14;
  const hits = [];
  for (const player of game.players) {
    if (player.hp <= 0) continue;
    const taken = hitTaken(player, base);
    applyDamage(player, taken);
    hits.push({ id: player.id, name: player.name, taken });
  }
  game.boss.lastAction = "attack";
  game.lastEvent = { type: "special", hits, at: Date.now() };
  return hits;
}

export function rallyClass(game) {
  if (game.phase === "lobby") throw new Error("Start the game first.");
  for (const player of game.players) {
    applyHeal(player, player.downed ? 35 : 20);
  }
  game.lastEvent = { type: "rally", at: Date.now() };
}

export function healTeammate(game, healerId, targetId) {
  if (game.phase !== "reveal" && game.phase !== "question") {
    throw new Error("Healing is only available during battle.");
  }
  const healer = game.players.find((p) => p.id === healerId);
  const target = game.players.find((p) => p.id === targetId);
  if (!healer || !target) throw new Error("Player not found.");
  if (healer.id === target.id) throw new Error("Choose a classmate to heal.");
  const canHeal = healer.role === "medic" || healer.streak >= 3;
  if (!canHeal) throw new Error("Medics and players on a 3+ streak can heal.");
  if (game.healsThisRound[healerId]) throw new Error("You already healed this round.");
  if (game.phase === "question" && game.answers[healerId] === undefined) {
    throw new Error("Lock in your answer before healing.");
  }
  const amount = healer.role === "medic" ? (target.downed ? 45 : 25) : target.downed ? 30 : 15;
  applyHeal(target, amount);
  healer.healsGiven += 1;
  game.healsThisRound[healerId] = targetId;
  game.lastEvent = { type: "heal", healer: healer.name, target: target.name, amount, at: Date.now() };
}

export function addDemoBots(game, count = 5) {
  if (game.phase !== "lobby") throw new Error("Add demo bots in the lobby.");
  const n = clamp(Number(count) || 5, 4, 6);
  const created = [];
  for (let i = 0; i < n; i += 1) {
    const role = ROLES[i % ROLES.length];
    created.push(addPlayer(game, { name: BOT_NAMES[i], role, bot: true }));
  }
  return created;
}

export function botAnswer(game, player) {
  if (!player.bot || game.phase !== "question") return;
  if (game.answers[player.id] !== undefined) return;
  const q = currentQuestion(game);
  const skill = 0.68 + (player.role === "historian" ? 0.1 : 0);
  const correct = Math.random() < skill;
  const choice = correct ? q.answer : (q.answer + 1 + Math.floor(Math.random() * 3)) % 4;
  submitAnswer(game, player.id, choice);
}

export function scheduleBots(game) {
  game.botDue = {};
  if (game.phase !== "question") return;
  for (const player of game.players.filter((p) => p.bot)) {
    game.botDue[player.id] = Date.now() + 1200 + Math.floor(Math.random() * 5000);
  }
}

export function tickGame(game, now = Date.now()) {
  let changed = false;
  for (const player of game.players) {
    if (player.bot) continue;
    if (player.lastSeen && now - player.lastSeen > 20000 && player.connected) {
      player.connected = false;
      changed = true;
    }
  }
  if (game.phase !== "question") return changed;
  for (const player of game.players.filter((p) => p.bot)) {
    const due = game.botDue?.[player.id];
    if (due && now >= due && game.answers[player.id] === undefined) {
      botAnswer(game, player);
      changed = true;
    }
  }
  if (game.timerEnabled && game.roundEndsAt && now >= game.roundEndsAt) {
    resolveRound(game);
    changed = true;
  }
  return changed;
}

export function touchPlayer(game, playerId) {
  const player = game.players.find((p) => p.id === playerId);
  if (!player) return;
  player.connected = true;
  player.lastSeen = Date.now();
}

export function setQuestions(game, list) {
  if (game.phase !== "lobby" && game.phase !== "ended") {
    throw new Error("Edit questions in the lobby or after a battle.");
  }
  game.questions = validateQuestions(list);
}

export function setTimer(game, { enabled, seconds }) {
  game.timerEnabled = Boolean(enabled);
  if (seconds) game.timerSeconds = clamp(Number(seconds) || 30, 10, 90);
}

export function playAgain(game) {
  game.phase = "lobby";
  game.outcome = null;
  game.questionIndex = 0;
  game.answers = {};
  game.roundSummary = null;
  game.lastEvent = { type: "lobby", at: Date.now() };
  for (const p of game.players) {
    p.hp = 100;
    p.downed = false;
    p.streak = 0;
    p.lastResult = null;
  }
  scaleBoss(game);
}

export function summary(game) {
  const players = [...game.players];
  const mvp = [...players].sort((a, b) => b.damageDealt - a.damageDealt)[0] || null;
  const healer = [...players].sort((a, b) => b.healsGiven - a.healsGiven)[0] || null;
  let hardest = null;
  let worst = -1;
  for (const q of game.questions) {
    const misses = game.stats.questionMisses[q.id] || 0;
    if (misses > worst) {
      worst = misses;
      hardest = { prompt: q.prompt, explanation: q.explanation, misses };
    }
  }
  const accuracy = game.stats.answers ? game.stats.correct / game.stats.answers : 0;
  return {
    outcome: game.outcome,
    accuracy,
    totalDamage: game.stats.totalDamage,
    mvp: mvp ? { name: mvp.name, damageDealt: mvp.damageDealt, role: mvp.roleLabel } : null,
    topHealer:
      healer && healer.healsGiven > 0
        ? { name: healer.name, healsGiven: healer.healsGiven, role: healer.roleLabel }
        : null,
    hardest,
    bossHp: game.boss.hp,
  };
}

export function publicState(game, viewer = { role: "host" }) {
  const q = currentQuestion(game);
  const reveal = game.phase === "reveal" || game.phase === "ended";
  const you = viewer.playerId ? game.players.find((p) => p.id === viewer.playerId) : null;
  return {
    code: game.code,
    phase: game.phase,
    outcome: game.outcome,
    questionIndex: game.questionIndex,
    questionCount: game.questions.length,
    timerEnabled: game.timerEnabled,
    timerSeconds: game.timerSeconds,
    roundEndsAt: game.roundEndsAt,
    answeredCount: Object.keys(game.answers).length,
    playerCount: game.players.length,
    boss: { ...game.boss },
    lastEvent: game.lastEvent,
    roundSummary: reveal ? game.roundSummary : null,
    summary: game.phase === "ended" ? summary(game) : null,
    questions:
      viewer.role === "host"
        ? game.questions.map((item) => ({ ...item }))
        : undefined,
    question:
      q && game.phase !== "lobby"
        ? {
            id: q.id,
            topic: q.topic,
            prompt: q.prompt,
            choices: q.choices,
            ...(reveal ? { answer: q.answer, explanation: q.explanation } : {}),
          }
        : null,
    players: game.players.map((p) => ({
      id: p.id,
      name: p.name,
      role: p.role,
      roleLabel: p.roleLabel,
      hp: p.hp,
      maxHp: p.maxHp,
      streak: p.streak,
      damageDealt: p.damageDealt,
      healsGiven: p.healsGiven,
      connected: p.connected,
      downed: p.downed,
      bot: p.bot,
      answered: game.answers[p.id] !== undefined,
      lastResult: reveal || viewer.playerId === p.id ? p.lastResult : null,
      canHeal:
        (p.role === "medic" || p.streak >= 3) &&
        !game.healsThisRound[p.id] &&
        (game.phase === "reveal" || (game.phase === "question" && game.answers[p.id] !== undefined)),
    })),
    you: you
      ? {
          id: you.id,
          name: you.name,
          role: you.role,
          roleLabel: you.roleLabel,
          hp: you.hp,
          maxHp: you.maxHp,
          streak: you.streak,
          damageDealt: you.damageDealt,
          healsGiven: you.healsGiven,
          downed: you.downed,
          answered: game.answers[you.id] !== undefined,
          choice: game.answers[you.id],
          lastResult: you.lastResult,
          canHeal:
            (you.role === "medic" || you.streak >= 3) &&
            !game.healsThisRound[you.id] &&
            (game.phase === "reveal" ||
              (game.phase === "question" && game.answers[you.id] !== undefined)),
        }
      : null,
  };
}

export function makeRoomCode(existing) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  for (let i = 0; i < 50; i += 1) {
    let code = "";
    const bytes = randomBytes(4);
    for (let j = 0; j < 4; j += 1) code += alphabet[bytes[j] % alphabet.length];
    if (!existing.has(code)) return code;
  }
  throw new Error("Could not allocate a room code.");
}
