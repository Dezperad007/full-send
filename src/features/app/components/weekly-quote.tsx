"use client";

import { useEffect, useState } from "react";
import { weeklyQuote, type Quote } from "@/features/app/lib/quotes";

/** One subtle line under the header: a space/science quote that changes every ISO week (Monday 00:00 UTC).
 *  Height is reserved up front (no layout shift); the text fades in after hydration. Tap to expand. */
export function WeeklyQuote() {
  const [q, setQ] = useState<Quote | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setQ(weeklyQuote()), []);
  return (
    <div className="si-quote-row">
      {q && (
        <button
          type="button"
          data-sfx="tapSoft"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          title={open ? undefined : `“${q.text}” — ${q.by}`}
          className={`si-quote si-focus ${open ? "si-quote-open" : ""}`}
        >
          <span className="sr-only">Quote of the week: </span>
          <span className="si-quote-text">“{q.text}”</span>
          <span className="si-quote-by"> — {q.by}{open && q.src ? `, ${q.src}` : ""}</span>
        </button>
      )}
    </div>
  );
}
