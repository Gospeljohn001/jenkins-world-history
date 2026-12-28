export default function Boss({ boss, eventType, compact = false }) {
  const mood =
    eventType === "special" || boss.lastAction === "attack"
      ? "attack"
      : boss.lastAction === "hit" || eventType === "reveal"
        ? "hit"
        : "idle";
  return (
    <div
      className={`boss-stage phase-${boss.phase} mood-${mood} ${compact ? "compact" : ""}`}
      aria-hidden={compact ? "true" : undefined}
    >
      <img
        className="boss-portrait"
        src="/mad-teacher-boss.jpg"
        alt={compact ? "" : "The Mad Teacher, boss of Industrialization"}
      />
      <div className="boss-flash" />
    </div>
  );
}
