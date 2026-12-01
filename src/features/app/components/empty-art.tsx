import { useId } from "react";

export type EmptyArtKind = "history" | "contacts" | "crews" | "plans" | "search" | "coins" | "generic";

/**
 * v3.61: small self-hosted vector illustrations for empty states (chrome + ice-cyan, same palette as the app).
 * Fixed 96x72 box so nothing shifts; decorative (aria-hidden). Motion is CSS-only and stops under prefers-reduced-motion.
 */
export function EmptyArt({ kind = "generic" }: { kind?: EmptyArtKind }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const g = (n: string) => `ea-${n}-${uid}`;
  return (
    <svg width="96" height="72" viewBox="0 0 96 72" fill="none" aria-hidden focusable="false" className="si-empty-art mx-auto block" data-kind={kind}>
      <defs>
        <radialGradient id={g("p")} cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#5b7fb5" />
          <stop offset=".55" stopColor="#14264a" />
          <stop offset="1" stopColor="#050b1a" />
        </radialGradient>
        <linearGradient id={g("c")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f2f9ff" />
          <stop offset=".5" stopColor="#6f8fba" />
          <stop offset="1" stopColor="#cfe3fa" />
        </linearGradient>
        <radialGradient id={g("h")} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#7fdcff" stopOpacity=".35" />
          <stop offset="1" stopColor="#7fdcff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* soft halo + orbit rings */}
      <ellipse cx="48" cy="38" rx="44" ry="30" fill={`url(#${g("h")})`} />
      <ellipse cx="48" cy="38" rx="42" ry="14" transform="rotate(-14 48 38)" stroke="rgba(127,220,255,.28)" strokeWidth="1" strokeDasharray="2 4" />
      <circle className="si-empty-twinkle" cx="88.7" cy="27.8" r="2" fill="#7fdcff" />
      <g className="si-empty-float">
        {kind === "history" && (
          <>
            <circle cx="48" cy="38" r="17" fill={`url(#${g("p")})`} stroke={`url(#${g("c")})`} strokeWidth="1.4" />
            <path d="M48 28v10l7 4" stroke="#bfe9ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M31 51c-5 3-9 6-12 10" stroke="rgba(127,220,255,.45)" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1 4" />
          </>
        )}
        {kind === "contacts" && (
          <>
            <circle cx="40" cy="38" r="14" fill={`url(#${g("p")})`} stroke={`url(#${g("c")})`} strokeWidth="1.4" />
            <circle cx="40" cy="34" r="4.5" fill="#bfe9ff" />
            <path d="M31 47c1.5-5 5-7 9-7s7.5 2 9 7" stroke="#bfe9ff" strokeWidth="2" strokeLinecap="round" />
            <circle cx="62" cy="42" r="10" fill={`url(#${g("p")})`} stroke="rgba(127,220,255,.55)" strokeWidth="1.2" />
            <path d="M62 37.5v9M57.5 42h9" stroke="#7fdcff" strokeWidth="1.8" strokeLinecap="round" />
          </>
        )}
        {kind === "crews" && (
          <>
            <path d="M48 24 33 50M48 24l15 26M33 50h30" stroke="rgba(127,220,255,.35)" strokeWidth="1" strokeDasharray="2 3" />
            {([[48, 24], [33, 50], [63, 50]] as const).map(([x, y]) => (
              <g key={`${x}-${y}`}>
                <circle cx={x} cy={y} r="9" fill={`url(#${g("p")})`} stroke={`url(#${g("c")})`} strokeWidth="1.3" />
                <circle cx={x} cy={y - 2} r="2.8" fill="#bfe9ff" />
                <path d={`M${x - 5} ${y + 5}c1-3 3-4 5-4s4 1 5 4`} stroke="#bfe9ff" strokeWidth="1.4" strokeLinecap="round" />
              </g>
            ))}
          </>
        )}
        {kind === "plans" && (
          <>
            <rect x="30" y="22" width="36" height="32" rx="6" fill={`url(#${g("p")})`} stroke={`url(#${g("c")})`} strokeWidth="1.4" />
            <path d="M30 32h36" stroke="rgba(191,233,255,.55)" strokeWidth="1.2" />
            <path d="M40 18v8M56 18v8" stroke="#bfe9ff" strokeWidth="2" strokeLinecap="round" />
            <circle cx="48" cy="44" r="5.5" stroke="#7fdcff" strokeWidth="1.6" />
            <path d="M48 41.5V44l2 1.3" stroke="#7fdcff" strokeWidth="1.4" strokeLinecap="round" />
          </>
        )}
        {kind === "search" && (
          <>
            <circle cx="44" cy="35" r="15" fill={`url(#${g("p")})`} stroke={`url(#${g("c")})`} strokeWidth="1.5" />
            <path d="M55 46l10 10" stroke="#bfe9ff" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M37 33c2-4 6-6 10-5" stroke="rgba(191,233,255,.6)" strokeWidth="1.6" strokeLinecap="round" />
          </>
        )}
        {kind === "coins" && (
          <>
            <circle cx="38" cy="38" r="14" fill={`url(#${g("p")})`} stroke={`url(#${g("c")})`} strokeWidth="1.4" />
            <circle cx="38" cy="38" r="9" stroke="rgba(191,233,255,.35)" strokeWidth="1" />
            <circle cx="60" cy="40" r="11" fill={`url(#${g("p")})`} stroke="rgba(127,220,255,.6)" strokeWidth="1.3" />
            <path d="M54 40h12m-4-4 4 4-4 4" stroke="#7fdcff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {kind === "generic" && (
          <>
            <circle cx="48" cy="38" r="16" fill={`url(#${g("p")})`} stroke={`url(#${g("c")})`} strokeWidth="1.4" />
            <ellipse cx="48" cy="38" rx="27" ry="8" transform="rotate(-14 48 38)" stroke="rgba(191,233,255,.6)" strokeWidth="1.6" />
            <circle cx="42" cy="32" r="3" fill="#fff" opacity=".7" />
          </>
        )}
      </g>
    </svg>
  );
}
