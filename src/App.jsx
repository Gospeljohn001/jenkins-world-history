"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import Boss from "./Boss.jsx";
import HpBar from "./HpBar.jsx";
import { fetchState, postGame } from "./api.js";
import { installAudioUnlock, isMuted, setMuted, sfx, unlockAudio } from "./audio.js";

const ROLES = [
  { id: "historian", label: "Historian", perk: "Bonus damage on correct answers" },
  { id: "diplomat", label: "Diplomat", perk: "Takes less damage from the boss" },
  { id: "revolutionary", label: "Revolutionary", perk: "Streaks hit harder" },
  { id: "medic", label: "Medic", perk: "Stronger heals and revives" },
];

const SESSION_KEY = "iron-leviathan-session";

function loadSession() {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  } catch {
    return null;
  }
}

function saveSession(data) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(data));
}

function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

function useQueryCode() {
  return useMemo(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return (params.get("code") || "").toUpperCase().slice(0, 4);
  }, []);
}

export default function App() {
  const queryCode = useQueryCode();
  const [screen, setScreen] = useState("landing");
  const [joinMode, setJoinMode] = useState(Boolean(queryCode));
  const [code, setCode] = useState(queryCode);
  const [name, setName] = useState("");
  const [role, setRole] = useState("historian");
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [muted, setMutedState] = useState(() => isMuted());
  const [manageOpen, setManageOpen] = useState(false);
  const [qr, setQr] = useState("");
  const [now, setNow] = useState(Date.now());
  const lastEvent = useRef(null);
  const lastPlayerCount = useRef(0);
  const lastTickSecond = useRef(null);
  const sessionRef = useRef(loadSession());

  useEffect(() => installAudioUnlock(), []);

  async function act(op, extra = {}) {
    const session = sessionRef.current;
    try {
      const data = await postGame({ ...session, op, ...extra });
      if (data.state) setState(data.state);
      setError("");
      return data;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }

  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    const op = session.kind === "host" ? "host:rejoin" : "student:rejoin";
    postGame({ op, ...session })
      .then((data) => {
        if (data.state) setState(data.state);
        setScreen(session.kind === "host" ? "host" : "student");
      })
      .catch(() => {
        clearSession();
        sessionRef.current = null;
      });
  }, []);

  useEffect(() => {
    if (screen !== "host" && screen !== "student") return undefined;
    let cancelled = false;
    const poll = async () => {
      const session = sessionRef.current;
      if (!session) return;
      try {
        const next = await fetchState(session);
        if (!cancelled) setState(next);
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    };
    poll();
    const id = setInterval(poll, 500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [screen]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!state?.lastEvent || state.lastEvent.at === lastEvent.current) return;
    lastEvent.current = state.lastEvent.at;
    const type = state.lastEvent.type;
    if (type === "start" || type === "question") sfx.start();
    if (type === "reveal") {
      if ((state.roundSummary?.damage || 0) > 0) {
        sfx.hit();
        if ((state.roundSummary?.hits || []).length >= 2 || (state.roundSummary?.damage || 0) >= 24) sfx.combo();
      } else sfx.hurt();
    }
    if (type === "special") sfx.special();
    if (type === "rally" || type === "heal") sfx.heal();
    if (type === "ended") {
      if (state.outcome === "victory") sfx.victory();
      else sfx.defeat();
    }
  }, [state]);

  useEffect(() => {
    if (!state) return;
    if (state.playerCount > lastPlayerCount.current && lastPlayerCount.current > 0) sfx.join();
    lastPlayerCount.current = state.playerCount;
  }, [state]);

  useEffect(() => {
    if (!state?.roundEndsAt || state.phase !== "question") {
      lastTickSecond.current = null;
      return;
    }
    const remaining = Math.max(0, Math.ceil((state.roundEndsAt - now) / 1000));
    if (remaining > 0 && remaining <= 5 && lastTickSecond.current !== remaining) {
      lastTickSecond.current = remaining;
      sfx.tick();
    }
  }, [now, state]);

  const joinUrl = state?.code ? `${window.location.origin}/?code=${state.code}` : "";

  useEffect(() => {
    if (!joinUrl) return;
    QRCode.toDataURL(joinUrl, { margin: 1, width: 220, color: { dark: "#1a140c", light: "#f3e6c4" } })
      .then(setQr)
      .catch(() => setQr(""));
  }, [joinUrl]);

  async function hostGame() {
    await unlockAudio();
    sfx.click();
    setError("");
    try {
      const data = await postGame({ op: "host:create" });
      const session = { kind: "host", code: data.hosted.code, hostToken: data.hosted.hostToken };
      sessionRef.current = session;
      saveSession(session);
      setState(data.state);
      setScreen("host");
      sfx.join();
    } catch (err) {
      setError(err.message);
    }
  }

  async function joinGame(e) {
    e.preventDefault();
    await unlockAudio();
    sfx.click();
    setError("");
    try {
      const data = await postGame({ op: "student:join", code, name, role });
      const session = { kind: "student", ...data.joined };
      sessionRef.current = session;
      saveSession(session);
      setState(data.state);
      setScreen("student");
      sfx.join();
    } catch (err) {
      setError(err.message);
    }
  }

  function leave() {
    clearSession();
    sessionRef.current = null;
    setState(null);
    setScreen("landing");
    window.history.replaceState({}, "", "/");
  }

  async function toggleMute() {
    await unlockAudio();
    const next = !isMuted();
    setMuted(next);
    setMutedState(next);
    if (!next) sfx.test();
  }

  if (screen === "host" && state) {
    return (
      <HostView
        state={state}
        act={act}
        qr={qr}
        joinUrl={joinUrl}
        muted={muted}
        toggleMute={toggleMute}
        manageOpen={manageOpen}
        setManageOpen={setManageOpen}
        now={now}
        error={error}
        leave={leave}
      />
    );
  }

  if (screen === "student" && state) {
    return (
      <StudentView
        state={state}
        act={act}
        now={now}
        error={error}
        leave={leave}
        muted={muted}
        toggleMute={toggleMute}
      />
    );
  }

  return (
    <main className="landing">
      <div className="rivets" />
      <p className="eyebrow">AP Modern World History · Unit 6 · 1700–1900</p>
      <img className="landing-boss" src="/mad-teacher-boss.jpg" alt="The Mad Teacher, boss of Industrialization" />
      <h1>The Mad Teacher</h1>
      <p className="lede">
        Class vs. Boss co-op. Answer together, keep the party standing, and survive the Mad Teacher of Industrialization, 1700–1900.
      </p>
      {error ? <div className="banner error">{error}</div> : null}
      {!joinMode ? (
        <div className="landing-actions">
          <button className="btn brass xl" onClick={hostGame}>
            Host a Game
          </button>
          <button className="btn ghost xl" onClick={() => setJoinMode(true)}>
            Join a Game
          </button>
        </div>
      ) : (
        <form className="join-card" onSubmit={joinGame}>
          <label>
            Room code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
              placeholder="ABCD"
              autoCapitalize="characters"
              required
            />
          </label>
          <label>
            Display name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} required />
          </label>
          <fieldset>
            <legend>Choose a role</legend>
            <div className="role-grid">
              {ROLES.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className={`role ${role === r.id ? "on" : ""}`}
                  onClick={() => setRole(r.id)}
                >
                  <strong>{r.label}</strong>
                  <span>{r.perk}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <button className="btn brass xl" type="submit">
            Enter the Arena
          </button>
          <button className="btn ghost" type="button" onClick={() => setJoinMode(false)}>
            Back
          </button>
        </form>
      )}
    </main>
  );
}

function HostView({
  state,
  act,
  qr,
  joinUrl,
  muted,
  toggleMute,
  manageOpen,
  setManageOpen,
  now,
  error,
  leave,
}) {
  const remaining = state.roundEndsAt ? Math.max(0, Math.ceil((state.roundEndsAt - now) / 1000)) : null;
  const eventType = state.lastEvent?.type;
  return (
    <div className={`host ${eventType === "reveal" ? "shake-hit" : ""} ${eventType === "special" ? "shake-hit" : ""}`}>
      <header className="host-top">
        <div>
          <p className="eyebrow">Projector view · Room</p>
          <div className="room-code">{state.code}</div>
          <a className="join-url" href={joinUrl}>
            {joinUrl}
          </a>
        </div>
        {qr ? <img className="qr" src={qr} alt={`QR code to join room ${state.code}`} /> : null}
        <div className="host-meta">
          <div>
            {state.playerCount} in party · {state.answeredCount} answered
          </div>
          {remaining !== null && state.phase === "question" ? <div className="timer">{remaining}s</div> : null}
          <button className="btn ghost" onClick={toggleMute}>
            {muted ? "Sound OFF" : "Sound ON"}
          </button>
        </div>
      </header>

      {error ? <div className="banner error">{error}</div> : null}

      <section className="arena">
        <div className="arena-copy">
          <h2>
            {state.boss.name} <span>({state.boss.era})</span>
          </h2>
          <p className="phase-tag">Phase {state.boss.phase}</p>
          <p className="boss-flavor">Mad Teacher of Industrialization · 1700–1900</p>
          <HpBar big value={state.boss.hp} max={state.boss.maxHp} label="Boss HP" flash={eventType === "reveal" ? "flash-hit" : ""} />
          {state.roundSummary ? <div className="dmg-float">-{state.roundSummary.damage}</div> : null}
        </div>
        <Boss boss={state.boss} eventType={eventType} />
      </section>

      {state.phase === "lobby" ? (
        <p className="prompt-line">Waiting for students. Share the code, then start when the party is ready.</p>
      ) : null}

      {state.question && state.phase !== "lobby" && state.phase !== "ended" ? (
        <section className="question-board">
          <p className="topic">
            Question {state.questionIndex + 1} / {state.questionCount} · {state.question.topic}
          </p>
          <h3>{state.question.prompt}</h3>
          <ol className="choices-host">
            {state.question.choices.map((c, i) => (
              <li key={c} className={state.question.answer === i ? "correct" : ""}>
                <b>{String.fromCharCode(65 + i)}</b> {c}
              </li>
            ))}
          </ol>
          {state.question.explanation ? <p className="explain">{state.question.explanation}</p> : null}
        </section>
      ) : null}

      {state.phase === "ended" && state.summary ? <Summary summary={state.summary} /> : null}

      <section className="party">
        {state.players.map((p) => (
          <article key={p.id} className={`card ${p.downed ? "downed" : ""} ${p.connected ? "" : "offline"}`}>
            <div className="card-top">
              <strong>{p.name}</strong>
              <span className={`badge role-${p.role}`}>{p.roleLabel}</span>
            </div>
            <HpBar
              value={p.hp}
              max={p.maxHp}
              flash={p.lastResult ? (p.lastResult.correct ? "flash-heal" : "flash-hit") : ""}
            />
            <div className="card-foot">
              {p.downed ? "Downed" : p.answered && state.phase === "question" ? "Locked in" : p.bot ? "Demo bot" : "Ready"}
              {p.streak >= 2 ? ` · streak ${p.streak}` : ""}
            </div>
          </article>
        ))}
      </section>

      <footer className="controls">
        {state.phase === "lobby" || state.phase === "ended" ? (
          <button className="btn brass" onClick={() => act(state.phase === "ended" ? "host:playAgain" : "host:start")}>
            {state.phase === "ended" ? "Play Again" : "Start Game"}
          </button>
        ) : null}
        {state.phase === "question" ? (
          <button className="btn brass" onClick={() => act("host:resolve")}>
            Show / Resolve Round
          </button>
        ) : null}
        {state.phase === "reveal" ? (
          <button className="btn brass" onClick={() => act("host:next")}>
            Next Question
          </button>
        ) : null}
        <button className="btn crimson" onClick={() => act("host:special")} disabled={state.phase === "lobby"}>
          Boss Special Attack
        </button>
        <button className="btn" onClick={() => act("host:rally")} disabled={state.phase === "lobby"}>
          Rally / Heal Class
        </button>
        <button className="btn" onClick={() => act("host:bots", { count: 5 })} disabled={state.phase !== "lobby"}>
          Add Demo Bots
        </button>
        <button className="btn ghost" onClick={() => setManageOpen(true)}>
          Manage Questions
        </button>
        <label className="timer-toggle">
          <input
            type="checkbox"
            checked={state.timerEnabled}
            onChange={(e) => act("host:timer", { enabled: e.target.checked, seconds: state.timerSeconds })}
          />
          Round timer
        </label>
        <button className="btn ghost" onClick={leave}>
          Leave
        </button>
      </footer>

      {manageOpen ? <QuestionDrawer state={state} act={act} onClose={() => setManageOpen(false)} /> : null}
    </div>
  );
}

function StudentView({ state, act, now, error, leave, muted, toggleMute }) {
  const you = state.you;
  const remaining = state.roundEndsAt ? Math.max(0, Math.ceil((state.roundEndsAt - now) / 1000)) : null;
  const [healTarget, setHealTarget] = useState("");
  if (!you) return <main className="student">Reconnecting…</main>;

  return (
    <main className={`student ${you.downed ? "is-downed" : ""}`}>
      <header className="student-top">
        <Boss boss={state.boss} eventType={state.lastEvent?.type} compact />
        <div>
          <p className="eyebrow">
            {you.name} · {you.roleLabel}
          </p>
          <strong>Room {state.code}</strong>
        </div>
        <div className="student-actions">
          <button className="btn ghost" onClick={toggleMute}>
            {muted ? "Sound OFF" : "Sound ON"}
          </button>
          <button className="btn ghost" onClick={leave}>
            Leave
          </button>
        </div>
      </header>
      {error ? <div className="banner error">{error}</div> : null}
      <HpBar value={you.hp} max={you.maxHp} label={you.downed ? "Downed — answer correctly to revive" : "Your HP"} />
      <HpBar big value={state.boss.hp} max={state.boss.maxHp} label="The Mad Teacher" />
      <div className="stats-row">
        <span>Damage {you.damageDealt}</span>
        <span>Streak {you.streak}</span>
        {remaining !== null && state.phase === "question" ? <span>{remaining}s</span> : null}
      </div>

      {state.phase === "lobby" ? <p className="prompt-line">Waiting for the teacher to start…</p> : null}

      {state.question && (state.phase === "question" || state.phase === "reveal") ? (
        <section>
          <p className="topic">{state.question.topic}</p>
          <h2>{state.question.prompt}</h2>
          <div className="answers">
            {state.question.choices.map((choice, i) => (
              <button
                key={choice}
                className={`answer ${state.question.answer === i ? "correct" : ""} ${you.choice === i ? "picked" : ""}`}
                disabled={state.phase !== "question" || you.answered}
                onClick={() => {
                  sfx.click();
                  act("student:answer", { choice: i });
                }}
              >
                <b>{String.fromCharCode(65 + i)}</b>
                <span>{choice}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {you.answered && state.phase === "question" ? <p className="prompt-line">Answer locked. Waiting for the class…</p> : null}

      {you.lastResult && state.phase !== "question" ? (
        <div className={`banner ${you.lastResult.correct ? "ok" : "bad"}`}>
          {you.lastResult.correct
            ? `Hit! You dealt ${you.lastResult.damage} damage.`
            : `The Mad Teacher hit you for ${you.lastResult.taken}.`}
          {state.question?.explanation ? <p>{state.question.explanation}</p> : null}
        </div>
      ) : null}

      {you.canHeal ? (
        <div className="heal-box">
          <label>
            Heal a classmate
            <select value={healTarget} onChange={(e) => setHealTarget(e.target.value)}>
              <option value="">Choose…</option>
              {state.players
                .filter((p) => p.id !== you.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.downed ? "(downed)" : `(${p.hp} HP)`}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="btn brass"
            disabled={!healTarget}
            onClick={() => act("student:heal", { targetId: healTarget })}
          >
            Heal / Revive
          </button>
        </div>
      ) : null}

      {state.phase === "ended" && state.summary ? <Summary summary={state.summary} /> : null}
    </main>
  );
}

function Summary({ summary }) {
  return (
    <section className={`summary ${summary.outcome}`}>
      <h2>{summary.outcome === "victory" ? "Victory" : "Defeat"}</h2>
      <p>Class accuracy: {(summary.accuracy * 100).toFixed(0)}%</p>
      <p>Total damage: {summary.totalDamage}</p>
      {summary.mvp ? (
        <p>
          MVP: {summary.mvp.name} ({summary.mvp.damageDealt} dmg)
        </p>
      ) : null}
      {summary.topHealer ? (
        <p>
          Top healer: {summary.topHealer.name} ({summary.topHealer.healsGiven})
        </p>
      ) : null}
      {summary.hardest ? (
        <p>
          Hardest question: {summary.hardest.prompt} — {summary.hardest.explanation}
        </p>
      ) : null}
    </section>
  );
}

function QuestionDrawer({ state, act, onClose }) {
  const [draft, setDraft] = useState(() =>
    (state.questions || []).map((q) => ({
      ...q,
      choices: [...q.choices],
    }))
  );

  function update(i, patch) {
    setDraft((prev) => prev.map((q, idx) => (idx === i ? { ...q, ...patch } : q)));
  }

  function save() {
    act("host:questions", { questions: draft });
    onClose();
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Manage Questions</h2>
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
        </header>
        <p>Edits apply to this session only. Save from the lobby or after a battle.</p>
        {draft.map((q, i) => (
          <div className="q-edit" key={q.id || i}>
            <input value={q.prompt} onChange={(e) => update(i, { prompt: e.target.value })} />
            {q.choices.map((c, ci) => (
              <input
                key={ci}
                value={c}
                onChange={(e) => {
                  const choices = [...q.choices];
                  choices[ci] = e.target.value;
                  update(i, { choices });
                }}
              />
            ))}
            <label>
              Correct
              <select value={q.answer} onChange={(e) => update(i, { answer: Number(e.target.value) })}>
                <option value={0}>A</option>
                <option value={1}>B</option>
                <option value={2}>C</option>
                <option value={3}>D</option>
              </select>
            </label>
            <textarea value={q.explanation} onChange={(e) => update(i, { explanation: e.target.value })} />
          </div>
        ))}
        <button
          className="btn"
          onClick={() =>
            setDraft((prev) => [
              ...prev,
              {
                id: `custom_${Date.now()}`,
                topic: "Custom",
                prompt: "New question prompt",
                choices: ["Choice A", "Choice B", "Choice C", "Choice D"],
                answer: 0,
                explanation: "Add a one-sentence historical explanation.",
              },
            ])
          }
        >
          Add question
        </button>
        <button className="btn brass" onClick={save}>
          Save session questions
        </button>
      </aside>
    </div>
  );
}
