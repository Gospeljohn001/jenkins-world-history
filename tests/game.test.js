import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createGame,
  addPlayer,
  startGame,
  submitAnswer,
  resolveRound,
  nextQuestion,
  bossSpecial,
  rallyClass,
  healTeammate,
  addDemoBots,
  publicState,
  reconnectPlayer,
  setQuestions,
  ROLES,
} from "../server/game.js";
import { DEFAULT_QUESTIONS } from "../server/questions.js";

function lobbyWith(names) {
  const game = createGame({ code: "ABCD", hostToken: "host-secret" });
  for (const name of names) {
    addPlayer(game, { name, role: "historian" });
  }
  return game;
}

describe("question bank", () => {
  it("ships 16-20 historically scoped Unit 6 questions", () => {
    assert.ok(DEFAULT_QUESTIONS.length >= 16 && DEFAULT_QUESTIONS.length <= 20);
    for (const q of DEFAULT_QUESTIONS) {
      assert.equal(q.choices.length, 4);
      assert.ok(q.answer >= 0 && q.answer <= 3);
      assert.ok(q.prompt.length > 20);
      assert.ok(q.explanation.length > 20);
    }
  });
});

describe("lobby and start", () => {
  it("creates a 4-letter room and unique player tokens", () => {
    const game = createGame({ code: "WXYZ", hostToken: "h" });
    const a = addPlayer(game, { name: "Maya", role: "medic" });
    const b = addPlayer(game, { name: "Luis", role: "diplomat" });
    assert.equal(game.code, "WXYZ");
    assert.notEqual(a.token, b.token);
    assert.equal(game.players.length, 2);
    assert.equal(a.hp, 100);
  });

  it("rejects invalid roles and empty names", () => {
    const game = createGame({ code: "TEST", hostToken: "h" });
    assert.throws(() => addPlayer(game, { name: "  ", role: "medic" }));
    assert.throws(() => addPlayer(game, { name: "Ada", role: "wizard" }));
    assert.ok(ROLES.includes("revolutionary"));
  });

  it("starts only with at least one player and hides answers from clients", () => {
    const game = lobbyWith(["A"]);
    startGame(game);
    assert.equal(game.phase, "question");
    const view = publicState(game, { role: "student", playerId: game.players[0].id });
    assert.equal(view.question.prompt, game.questions[0].prompt);
    assert.equal(view.question.answer, undefined);
    assert.equal(view.question.explanation, undefined);
  });

  it("hides the first question from students while the room is still in the lobby", () => {
    const game = lobbyWith(["A"]);
    const view = publicState(game, { role: "student", playerId: game.players[0].id });
    assert.equal(view.phase, "lobby");
    assert.equal(view.question, null);
  });

  it("returns a student's locked choice so the phone can highlight it", () => {
    const game = lobbyWith(["A"]);
    startGame(game);
    submitAnswer(game, game.players[0].id, 2);
    const view = publicState(game, { role: "student", playerId: game.players[0].id });
    assert.equal(view.you.answered, true);
    assert.equal(view.you.choice, 2);
  });
});

describe("combat", () => {
  it("correct answers damage the boss and wrong answers hurt the student", () => {
    const game = lobbyWith(["A", "B"]);
    startGame(game);
    const q = game.questions[0];
    const a = game.players[0];
    const b = game.players[1];
    submitAnswer(game, a.id, q.answer);
    submitAnswer(game, b.id, (q.answer + 1) % 4);
    const beforeBoss = game.boss.hp;
    resolveRound(game);
    assert.ok(game.boss.hp < beforeBoss);
    assert.ok(b.hp < 100);
    assert.equal(a.lastResult.correct, true);
    assert.equal(b.lastResult.correct, false);
    assert.equal(game.phase, "reveal");
    const view = publicState(game, { role: "host" });
    assert.equal(view.question.answer, q.answer);
    assert.ok(view.question.explanation);
  });

  it("downs a student at 0 HP without kicking them out", () => {
    const game = lobbyWith(["A"]);
    startGame(game);
    const p = game.players[0];
    p.hp = 10;
    submitAnswer(game, p.id, (game.questions[0].answer + 1) % 4);
    resolveRound(game);
    assert.equal(p.hp, 0);
    assert.equal(p.downed, true);
    assert.equal(game.players.length, 1);
  });

  it("revives a downed student who answers correctly", () => {
    const game = lobbyWith(["A", "B"]);
    startGame(game);
    const p = game.players[0];
    p.hp = 0;
    p.downed = true;
    submitAnswer(game, p.id, game.questions[0].answer);
    resolveRound(game);
    assert.equal(p.downed, false);
    assert.ok(p.hp > 0);
  });

  it("lets medics heal a downed classmate", () => {
    const game = createGame({ code: "HEAL", hostToken: "h" });
    const medic = addPlayer(game, { name: "Nurse", role: "medic" });
    const hurt = addPlayer(game, { name: "Hurt", role: "historian" });
    startGame(game);
    hurt.hp = 0;
    hurt.downed = true;
    submitAnswer(game, medic.id, game.questions[0].answer);
    submitAnswer(game, hurt.id, game.questions[0].answer);
    resolveRound(game);
    healTeammate(game, medic.id, hurt.id);
    assert.equal(hurt.downed, false);
    assert.ok(hurt.hp > 0);
    assert.ok(medic.healsGiven >= 1);
  });
});

describe("host actions", () => {
  it("advances questions, fires specials, and rallies the class", () => {
    const game = lobbyWith(["A", "B"]);
    startGame(game);
    submitAnswer(game, game.players[0].id, game.questions[0].answer);
    resolveRound(game);
    nextQuestion(game);
    assert.equal(game.phase, "question");
    assert.equal(game.questionIndex, 1);
    const hp = game.players[0].hp;
    bossSpecial(game);
    assert.ok(game.players[0].hp <= hp);
    game.players[0].hp = 40;
    rallyClass(game);
    assert.ok(game.players[0].hp > 40);
  });

  it("adds demo bots that occupy party slots", () => {
    const game = lobbyWith(["TeacherKid"]);
    addDemoBots(game, 5);
    assert.equal(game.players.filter((p) => p.bot).length, 5);
    assert.ok(game.players.length >= 6);
  });

  it("ends in victory when the boss falls and defeat when questions run out", () => {
    const win = lobbyWith(["A"]);
    startGame(win);
    win.boss.hp = 1;
    submitAnswer(win, win.players[0].id, win.questions[0].answer);
    resolveRound(win);
    assert.equal(win.phase, "ended");
    assert.equal(win.outcome, "victory");

    const lose = lobbyWith(["A"]);
    startGame(lose);
    lose.questionIndex = lose.questions.length - 1;
    lose.boss.hp = 9999;
    lose.boss.maxHp = 9999;
    submitAnswer(lose, lose.players[0].id, (lose.questions.at(-1).answer + 1) % 4);
    resolveRound(lose);
    nextQuestion(lose);
    assert.equal(lose.phase, "ended");
    assert.equal(lose.outcome, "defeat");
  });

  it("reconnects a sleeping student by token", () => {
    const game = lobbyWith(["Maya"]);
    const p = game.players[0];
    p.connected = false;
    const again = reconnectPlayer(game, p.id, p.token);
    assert.equal(again.id, p.id);
    assert.equal(again.connected, true);
  });

  it("lets the host replace session questions", () => {
    const game = lobbyWith(["A"]);
    setQuestions(game, [
      {
        prompt: "Custom prompt about the Berlin Conference of 1884-85?",
        choices: ["A", "B", "C", "D"],
        answer: 2,
        explanation: "The Berlin Conference set rules for European claims in Africa.",
      },
    ]);
    assert.equal(game.questions.length, 1);
    assert.equal(game.questions[0].answer, 2);
  });
});
