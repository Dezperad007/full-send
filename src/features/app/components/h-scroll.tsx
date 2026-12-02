"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { DRAG_THRESHOLD, edgesOf, stepAmount, wheelDelta, wouldScroll } from "@/features/app/lib/h-scroll";

type Edges = { left: boolean; right: boolean };
const NONE: Edges = { left: false, right: false };

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Horizontal chip-row scroller: wheel and drag work on a pointer, arrows appear on desktop when there's more that way,
 *  edge fades, focused chips scroll into view. Touch scrolling is left to the browser. */
export function HScroll({ children, className, ...rest }: { children: ReactNode; className?: string } & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; sl: number; moved: boolean } | null>(null);
  const [edges, setEdges] = useState<Edges>(NONE);

  const sync = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = edgesOf(el.scrollLeft, el.scrollWidth, el.clientWidth);
    setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    const watch = () => { for (const c of el.children) ro.observe(c); };
    watch();
    const mo = new MutationObserver(() => { watch(); sync(); });
    mo.observe(el, { childList: true });
    el.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => { ro.disconnect(); mo.disconnect(); el.removeEventListener("scroll", sync); window.removeEventListener("resize", sync); };
  }, [sync]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const d = wheelDelta(e, el.clientWidth);
      if (d === null) return;
      const max = el.scrollWidth - el.clientWidth;
      if (!wouldScroll(el.scrollLeft, max, d)) return;
      e.preventDefault();
      el.scrollLeft += d;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      drag.current = { id: e.pointerId, x: e.clientX, sl: el.scrollLeft, moved: false };
    };
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) < DRAG_THRESHOLD) return;
      if (!d.moved) {
        d.moved = true;
        try { el.setPointerCapture(e.pointerId); } catch { /* already released */ }
        el.style.cursor = "grabbing";
        el.style.userSelect = "none";
      }
      el.scrollLeft = d.sl - dx;
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      if (d.moved) {
        try { el.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
        el.style.cursor = "";
        el.style.userSelect = "";
        const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); };
        el.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => el.removeEventListener("click", swallow, true), 400);
      }
      drag.current = null;
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onFocus = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLElement) || t === el || !el.contains(t)) return;
      t.scrollIntoView({ inline: "nearest", block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    };
    el.addEventListener("focusin", onFocus);
    return () => el.removeEventListener("focusin", onFocus);
  }, []);

  const step = (dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: stepAmount(el.clientWidth, dir), behavior: reducedMotion() ? "auto" : "smooth" });
  };

  const btn = "si-hscroll-btn";
  return (
    <div className="si-hscroll">
      <div
        ref={ref}
        data-fade-l={edges.left || undefined}
        data-fade-r={edges.right || undefined}
        className={cn("si-hscroll-scroller no-scrollbar flex overflow-x-auto", className)}
        {...rest}
      >
        {children}
      </div>
      <button type="button" className={btn} data-side="l" hidden={!edges.left} aria-label="Scroll left" tabIndex={edges.left ? 0 : -1} onClick={() => step(-1)}>
        <ChevronLeft className="size-3.5" aria-hidden />
      </button>
      <button type="button" className={btn} data-side="r" hidden={!edges.right} aria-label="Scroll right" tabIndex={edges.right ? 0 : -1} onClick={() => step(1)}>
        <ChevronRight className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}
