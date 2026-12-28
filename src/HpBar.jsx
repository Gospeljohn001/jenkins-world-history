export default function HpBar({ value, max, label, big = false, flash }) {
  const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const tone = pct > 55 ? "ok" : pct > 25 ? "warn" : "low";
  return (
    <div className={`hp ${big ? "hp-big" : ""} ${flash || ""}`}>
      {label ? (
        <div className="hp-label">
          <span>{label}</span>
          <span>
            {Math.max(0, Math.round(value))} / {max}
          </span>
        </div>
      ) : null}
      <div className="hp-track">
        <div className={`hp-fill ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
