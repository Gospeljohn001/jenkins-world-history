export default function Boss({ boss, eventType }) {
  const mood = eventType === "special" || boss.lastAction === "attack" ? "attack" : boss.lastAction === "hit" ? "hit" : "idle";
  return (
    <div className={`boss-stage phase-${boss.phase} mood-${mood}`} aria-hidden="true">
      <svg viewBox="0 0 640 280" className="boss-svg">
        <defs>
          <linearGradient id="iron" x1="0" x2="1">
            <stop offset="0" stopColor="#3a414d" />
            <stop offset="0.5" stopColor="#8b7350" />
            <stop offset="1" stopColor="#2a3038" />
          </linearGradient>
          <radialGradient id="furnace" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#ffd27a" />
            <stop offset="0.55" stopColor="#e25822" />
            <stop offset="1" stopColor="#5a1208" />
          </radialGradient>
        </defs>
        <ellipse cx="320" cy="248" rx="210" ry="16" fill="#000" opacity="0.35" />
        <g className="boss-body">
          <rect x="150" y="92" width="340" height="120" rx="18" fill="url(#iron)" stroke="#c9a15b" strokeWidth="4" />
          <rect x="188" y="118" width="264" height="28" rx="6" fill="#1b2028" />
          <circle cx="230" cy="168" r="22" fill="#1b2028" stroke="#c9a15b" strokeWidth="3" />
          <circle cx="410" cy="168" r="22" fill="#1b2028" stroke="#c9a15b" strokeWidth="3" />
          <g className="gear gear-a">
            <circle cx="230" cy="168" r="10" fill="#c9a15b" />
          </g>
          <g className="gear gear-b">
            <circle cx="410" cy="168" r="10" fill="#c9a15b" />
          </g>
          <rect x="268" y="70" width="104" height="40" rx="8" fill="#4b5563" stroke="#c9a15b" strokeWidth="3" />
          <rect x="292" y="28" width="18" height="48" fill="#6b7280" />
          <rect x="330" y="18" width="22" height="58" fill="#6b7280" />
          <circle cx="301" cy="24" r="10" fill="#9ca3af" className="smoke" />
          <circle cx="341" cy="14" r="12" fill="#9ca3af" className="smoke delay" />
          <circle cx="268" cy="132" r="16" fill="url(#furnace)" className="eye" />
          <circle cx="372" cy="132" r="16" fill="url(#furnace)" className="eye" />
          <path d="M250 188 H390" stroke="#e25822" strokeWidth="6" className="mouth" />
          <rect x="118" y="128" width="40" height="18" rx="4" fill="#6b7280" />
          <rect x="482" y="128" width="40" height="18" rx="4" fill="#6b7280" />
          <path d="M118 146 L78 188" stroke="#c9a15b" strokeWidth="8" />
          <path d="M522 146 L562 188" stroke="#c9a15b" strokeWidth="8" />
        </g>
      </svg>
    </div>
  );
}
