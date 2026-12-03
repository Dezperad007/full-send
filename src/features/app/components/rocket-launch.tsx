"use client";

import { useEffect, useState, useRef } from "react";
import { useSfx } from "@/features/app/audio/use-lazy-sfx";
import { MissionChecks } from "@/features/app/components/hud";
import { haptic } from "@/features/app/lib/haptics";
import type { ChainKey } from "@/features/app/lib/chains";
import { countdownBeep, countdownFinal, rocketWhoosh, launchSuccess } from "@/features/app/audio/send-it-sfx";

// ─── Types ────────────────────────────────────────────────────────────────────

type Rocket = {
  id: number;
  x: number;          // % from left (5–95)
  launchDelay: number; // ms until this rocket fires
  flightMs: number;    // ms for full ascent
  scale: number;
  color: string;       // accent color for this rocket
  launched: boolean;
  progress: number;    // 0–1 flight progress (for trail)
};

type Particle = {
  id: number;
  x: number; y: number;
  vx: number; vy: number;
  life: number; maxLife: number;
  color: string; size: number;
};

type SpeedLine = {
  id: number;
  x: number;          // % from left
  y: number;          // % from top (start)
  length: number;     // px
  opacity: number;
  speed: number;      // % per frame
};

// ─── Constants ────────────────────────────────────────────────────────────────

const ROCKET_COLORS = ["#7FDCFF", "#9DB7D9", "#38BDF8", "#C7D8EE", "#A78BFA", "#60A5FA"];
const PARTICLE_COLORS = ["#7FDCFF", "#38BDF8", "#FFFFFF", "#A78BFA", "#FDE68A"];

// ─── Rocket factory ───────────────────────────────────────────────────────────

function makeRockets(count: number): Rocket[] {
  const n = Math.min(Math.max(count, 1), 12);
  // Spread evenly with some jitter, keep 8% margin from edges
  const spread = 84 / Math.max(n - 1, 1);
  return Array.from({ length: n }, (_, i) => ({
    id: i,
    x: 8 + spread * i + (n > 1 ? (Math.random() - 0.5) * Math.min(spread * 0.4, 8) : 0),
    launchDelay: i * 220 + Math.random() * 120,
    flightMs: 1200 + Math.random() * 700,
    scale: 0.72 + Math.random() * 0.56,
    color: ROCKET_COLORS[i % ROCKET_COLORS.length],
    launched: false,
    progress: 0,
  }));
}

// ─── Props ────────────────────────────────────────────────────────────────────

type RocketLaunchProps = {
  count: number;
  isSuccess: boolean;
  chains?: ChainKey[];
  onComplete?: () => void;
};

// ─── Main component ───────────────────────────────────────────────────────────

export function RocketLaunch({ count, isSuccess, chains = [], onComplete }: RocketLaunchProps) {
  const clampedCount = Math.min(Math.max(count, 1), 12);
  // Use a ref so makeRockets (which calls Math.random) only runs once per mount,
  // even in React strict mode / concurrent re-renders.
  const rocketsRef = useRef<Rocket[] | null>(null);
  if (!rocketsRef.current) rocketsRef.current = makeRockets(clampedCount);
  const rockets = rocketsRef.current;

  const [phase, setPhase] = useState<"countdown" | "launch" | "done">("countdown");
  const [countdownNum, setCountdownNum] = useState(3);
  const [launchedIds, setLaunchedIds] = useState<Set<number>>(new Set());
  const [particles, setParticles] = useState<Particle[]>([]);
  const [, setSpeedLines] = useState<SpeedLine[]>([]);

  const particlesRef = useRef<Particle[]>([]);
  const speedLinesRef = useRef<SpeedLine[]>([]);
  const particleIdRef = useRef(0);
  const lineIdRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const sfxPlayer = useSfx();

  // ── Countdown → launch sequence ────────────────────────────────────────────
  useEffect(() => {
    if (!isSuccess) { setPhase("done"); return; }

    sfxPlayer.play(countdownBeep); haptic("light");
    const t1 = setTimeout(() => { setCountdownNum(2); sfxPlayer.play(countdownBeep); haptic("light"); }, 700);
    const t2 = setTimeout(() => { setCountdownNum(1); sfxPlayer.play(countdownFinal); haptic("medium"); }, 1400);
    const t3 = setTimeout(() => {
      setPhase("launch");
      haptic("heavy");

      rockets.forEach((r, i) => {
        setTimeout(() => {
          setLaunchedIds((prev) => new Set([...prev, r.id]));
          spawnBurst(r.x, r.scale, r.color);
          if (i < 6) sfxPlayer.play(rocketWhoosh);
        }, r.launchDelay);
      });

      const totalMs = Math.max(...rockets.map((r) => r.launchDelay + r.flightMs)) + 1000;
      setTimeout(() => { sfxPlayer.play(launchSuccess); haptic("success"); }, totalMs - 700);
      setTimeout(() => { setPhase("done"); onComplete?.(); }, totalMs);
    }, 2100);

    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Particle burst on launch ───────────────────────────────────────────────
  function spawnBurst(rocketX: number, scale: number, color: string) {
    const burst = 20 + Math.floor(scale * 14);
    const newP: Particle[] = Array.from({ length: burst }, () => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      const speed = 1.5 + Math.random() * 5;
      return {
        id: particleIdRef.current++,
        x: rocketX,
        y: 82,
        vx: Math.cos(angle) * speed * 0.35,
        vy: Math.sin(angle) * speed,
        life: 1,
        maxLife: 0.5 + Math.random() * 0.9,
        color: Math.random() > 0.4 ? color : PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)],
        size: 1.5 + Math.random() * 3.5,
      };
    });
    particlesRef.current = [...particlesRef.current, ...newP];
  }

  // ── Spawn speed lines during launch phase ─────────────────────────────────
  function spawnSpeedLine() {
    const line: SpeedLine = {
      id: lineIdRef.current++,
      x: 5 + Math.random() * 90,
      y: 10 + Math.random() * 60,
      length: 20 + Math.random() * 60,
      opacity: 0.15 + Math.random() * 0.35,
      speed: 1.2 + Math.random() * 2,
    };
    speedLinesRef.current = [...speedLinesRef.current, line];
  }

  // ── Animation loop ────────────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== "launch") return;
    let last = performance.now();
    let frameCount = 0;

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      frameCount++;

      // Spawn speed lines occasionally
      if (frameCount % 4 === 0 && speedLinesRef.current.length < 20) {
        spawnSpeedLine();
      }

      // Update particles
      particlesRef.current = particlesRef.current
        .map((p) => ({
          ...p,
          x: p.x + p.vx * dt * 60,
          y: p.y + p.vy * dt * 60,
          vy: p.vy + 0.12 * dt * 60,
          life: p.life - dt / p.maxLife,
        }))
        .filter((p) => p.life > 0);

      // Update speed lines — scroll upward and fade
      speedLinesRef.current = speedLinesRef.current
        .map((l) => ({ ...l, y: l.y - l.speed * dt * 60 }))
        .filter((l) => l.y > -5);

      setParticles([...particlesRef.current]);
      setSpeedLines([...speedLinesRef.current]);

      if (phase === "launch" || particlesRef.current.length > 0) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [phase]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[var(--si-bg)] select-none">
      {/* Starfield */}
      <StarField phase={phase} />

      {/* Warp-speed streaks */}
      <WarpField active={phase === "launch"} />

      {/* Planet horizon */}
      <div
        className="absolute left-1/2 -translate-x-1/2 rounded-[50%]"
        style={{
          bottom: "-62%", width: "180%", aspectRatio: "1 / 1",
          background: "radial-gradient(circle at 50% 8%, #2b5ea8 0%, #10254d 18%, #050b1d 40%)",
          boxShadow: "0 -6px 50px rgba(127,220,255,0.35), inset 0 6px 22px rgba(190,230,255,0.35)",
        }}
      />

      {/* Launch platform glow */}
      <div
        className="absolute left-0 right-0"
        style={{
          bottom: "17.5%",
          height: "2px",
          background: "linear-gradient(90deg, transparent 0%, #7FDCFF 20%, #E8F1FF 50%, #7FDCFF 80%, transparent 100%)",
          boxShadow: "0 0 20px 4px rgba(127,220,255,0.4)",
          opacity: phase === "launch" ? 0.6 : 0.9,
          transition: "opacity 0.8s",
        }}
      />

      {/* Rockets */}
      {rockets.map((r) => (
        <RocketSprite
          key={r.id}
          rocket={r}
          launched={launchedIds.has(r.id)}
          phase={phase}
        />
      ))}

      {/* Particle canvas */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 15 }}>
        <defs>
          <filter id="glow">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        {particles.map((p) => (
          <circle
            key={p.id}
            cx={`${p.x}%`}
            cy={`${p.y}%`}
            r={Math.max(0.5, p.size * p.life)}
            fill={p.color}
            opacity={p.life * 0.95}
            filter="url(#glow)"
          />
        ))}
      </svg>

      {/* Countdown */}
      {phase === "countdown" && (
        <div className="absolute inset-0 flex items-center justify-center z-20">
          <div className="text-center">
            <div
              key={countdownNum}
              className="si-display si-metal font-black leading-none"
              style={{
                fontSize: "clamp(80px, 25vw, 140px)",
                filter: "drop-shadow(0 0 30px rgba(127,220,255,0.55))",
                animation: "countdownPop 0.3s ease-out",
              }}
            >
              {countdownNum}
            </div>
            <div className="si-display text-[10px] tracking-[0.34em] mt-4 text-[var(--si-accent)]">
              T-MINUS · MISSION CONTROL
            </div>
            <div className="si-panel mx-auto mt-6 w-[260px] px-4 py-3 text-left">
              <p className="si-label mb-2 text-[var(--si-accent)]">Go / No-go poll</p>
              <MissionChecks chains={chains.slice(0, 4)} />
            </div>
          </div>
        </div>
      )}

      {/* Launch badge */}
      {phase === "launch" && (
        <div className="absolute top-4 right-4 z-20 text-right">
          <div
            className="si-display si-metal font-black text-xl leading-none"
            
          >
            {clampedCount}
          </div>
          <div className="si-display text-[10px] tracking-[0.25em] mt-1 text-[var(--si-muted)]">
            ROCKET{clampedCount !== 1 ? "S" : ""} AWAY
          </div>
        </div>
      )}

      {/* CSS animation */}
      <style>{`
        @keyframes countdownPop {
          from { transform: scale(1.4); opacity: 0.6; }
          to   { transform: scale(1);   opacity: 1; }
        }
        @keyframes exhaustFlicker {
          0%,100% { opacity: 0.85; transform: scaleX(1) translateX(-50%); }
          50%      { opacity: 1;    transform: scaleX(1.15) translateX(-50%); }
        }
        @keyframes exhaustCore {
          0%,100% { opacity: 1; height: 14px; }
          50%      { opacity: 0.8; height: 18px; }
        }
      `}</style>
    </div>
  );
}

// ─── Rocket sprite ─────────────────────────────────────────────────────────────

function RocketSprite({
  rocket, launched, phase,
}: {
  rocket: Rocket;
  launched: boolean;
  phase: string;
}) {
  const color = rocket.color;
  const darkColor = "#2a4466";

  return (
    <div
      className="absolute pointer-events-none"
      style={{
        left: `${rocket.x}%`,
        bottom: "18%",
        transform: `translateX(-50%) scale(${rocket.scale})`,
        transition: launched
          ? `bottom ${rocket.flightMs}ms cubic-bezier(0.15, 0.6, 0.35, 1), opacity ${rocket.flightMs * 0.15}ms ${rocket.flightMs * 0.85}ms ease-out`
          : "none",
        ...(launched && phase === "launch"
          ? { bottom: "130%", opacity: 0 }
          : {}),
        zIndex: 10,
      }}
    >
      {/* Rocket SVG — more detailed design */}
      <svg width="30" height="58" viewBox="0 0 30 58" fill="none" xmlns="http://www.w3.org/2000/svg">
        {/* Body gradient shell */}
        <defs>
          <linearGradient id={`body-${rocket.id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={darkColor} />
            <stop offset="40%" stopColor={color} />
            <stop offset="100%" stopColor={darkColor} />
          </linearGradient>
          <linearGradient id={`nose-${rocket.id}`} x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.9" />
            <stop offset="100%" stopColor={color} />
          </linearGradient>
        </defs>

        {/* Body */}
        <path
          d={`M15 3 C15 3 23 12 23 30 L15 35 L7 30 C7 12 15 3 15 3Z`}
          fill={`url(#body-${rocket.id})`}
        />
        {/* Body highlight */}
        <path
          d="M15 5 C15 5 18 12 18.5 25 L15 27 C15 27 15 12 15 5Z"
          fill="white"
          opacity="0.15"
        />

        {/* Nose cone */}
        <path
          d="M15 3 C15 3 12 8 12 14 L15 16 L18 14 C18 8 15 3 15 3Z"
          fill={`url(#nose-${rocket.id})`}
          opacity="0.9"
        />

        {/* Porthole */}
        <circle cx="15" cy="20" r="4.5" fill="#000814" stroke={color} strokeWidth="1.5" />
        <circle cx="15" cy="20" r="2.5" fill="#001830" />
        <circle cx="15" cy="20" r="1.5" fill={color} opacity="0.7" />
        {/* Porthole glint */}
        <circle cx="16.2" cy="18.8" r="0.7" fill="white" opacity="0.8" />

        {/* Fins */}
        <path d="M7 30 L2 42 L8 36 Z" fill={darkColor} opacity="0.9" />
        <path d="M23 30 L28 42 L22 36 Z" fill={darkColor} opacity="0.9" />
        {/* Fin highlights */}
        <path d="M7 30 L5 36 L8 34 Z" fill={color} opacity="0.4" />
        <path d="M23 30 L25 36 L22 34 Z" fill={color} opacity="0.4" />

        {/* Engine bell */}
        <path d="M10 34 L12 38 L18 38 L20 34 Z" fill="#111" stroke="#222" strokeWidth="0.5" />
        <path d="M12 36 L18 36" stroke={color} strokeWidth="0.5" opacity="0.5" />

        {/* Glow outline */}
        <path
          d="M15 3 C15 3 23 12 23 30 L15 35 L7 30 C7 12 15 3 15 3Z"
          fill="none"
          stroke={color}
          strokeWidth="0.8"
          opacity="0.5"
        />
      </svg>

      {/* Exhaust system — only when launched */}
      {launched && (
        <div
          className="absolute left-1/2"
          style={{ bottom: "-4px", transform: "translateX(-50%)" }}
        >
          {/* Outer exhaust (wide, dim) */}
          <div style={{
            width: "16px",
            height: "28px",
            background: `linear-gradient(to bottom, ${color} 0%, ${color}88 30%, transparent 100%)`,
            borderRadius: "0 0 60% 60%",
            filter: "blur(4px)",
            opacity: 0.5,
            transform: "translateX(-50%)",
            position: "absolute",
            left: "50%",
            animation: "exhaustFlicker 80ms infinite",
          }} />
          {/* Inner core (narrow, bright) */}
          <div style={{
            width: "6px",
            height: "14px",
            background: `linear-gradient(to bottom, #FFFFFF 0%, ${color} 50%, transparent 100%)`,
            borderRadius: "0 0 50% 50%",
            filter: "blur(1px)",
            opacity: 0.95,
            transform: "translateX(-50%)",
            position: "absolute",
            left: "50%",
            animation: "exhaustCore 60ms infinite",
          }} />
        </div>
      )}
    </div>
  );
}

// ─── Starfield ────────────────────────────────────────────────────────────────

function StarField({ phase }: { phase: string }) {
  const starsRef = useRef<Array<{id:number;x:number;y:number;size:number;opacity:number;blink:boolean;blinkSpeed:number}> | null>(null);
  if (!starsRef.current) {
    starsRef.current = Array.from({ length: 80 }, (_, i) => ({
      id: i,
      x: Math.random() * 100,
      y: Math.random() * 85,
      size: Math.random() < 0.15 ? 2.5 : Math.random() * 1.5 + 0.5,
      opacity: 0.2 + Math.random() * 0.7,
      blink: Math.random() > 0.65,
      blinkSpeed: 1000 + Math.random() * 3000,
    }));
  }
  const stars = starsRef.current;

  return (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{ transition: "opacity 0.5s", opacity: phase === "countdown" ? 0.8 : 1 }}
    >
      {stars.map((s) => (
        <div
          key={s.id}
          style={{
            position: "absolute",
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: s.size,
            height: s.size,
            borderRadius: "50%",
            background: s.size > 2 ? "#CFE8FF" : "#FFFFFF",
            opacity: s.opacity,
            boxShadow: s.size > 2 ? `0 0 ${s.size * 2}px rgba(127,220,255,0.6)` : "none",
            animation: s.blink ? `pulse ${s.blinkSpeed}ms infinite alternate` : "none",
          }}
        />
      ))}
    </div>
  );
}

// ─── Warp field (canvas, radial hyperspace streaks) ───────────────────────────

function WarpField({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !active) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = w / 2, cy = h * 0.42;
    const pts = Array.from({ length: 140 }, () => ({ a: Math.random() * Math.PI * 2, d: Math.random() * 40, v: 0.5 + Math.random() * 1.5, hue: Math.random() }));
    let raf = 0, speed = 1;
    const tick = () => {
      speed = Math.min(speed * 1.035, 26);
      ctx.fillStyle = "rgba(3,6,15,0.35)"; ctx.fillRect(0, 0, w, h);
      for (const p of pts) {
        const d0 = p.d; p.d += p.v * speed;
        if (p.d > Math.max(w, h)) { p.d = Math.random() * 20; p.a = Math.random() * Math.PI * 2; }
        const x0 = cx + Math.cos(p.a) * d0, y0 = cy + Math.sin(p.a) * d0;
        const x1 = cx + Math.cos(p.a) * p.d, y1 = cy + Math.sin(p.a) * p.d;
        ctx.strokeStyle = p.hue > 0.82 ? "rgba(167,139,250,0.8)" : p.hue > 0.4 ? "rgba(127,220,255,0.85)" : "rgba(232,241,255,0.9)";
        ctx.lineWidth = Math.min(2.2, 0.4 + p.d / 260);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" style={{ zIndex: 5, opacity: active ? 0.9 : 0, transition: "opacity .6s" }} />;
}
