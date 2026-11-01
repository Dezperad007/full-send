"use client";

import { useEffect, useRef } from "react";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { AlertTriangle } from "lucide-react";
import { Btn } from "@/features/app/components/ui";

type Req = { title: string; body?: string; confirm?: string; cancel?: string; danger?: boolean; resolve: (ok: boolean) => void };
const reqAtom = atom<Req | null>(null);

/** Promise-based replacement for window.confirm, rendered in the Chrome Orbit style. */
export function useConfirm() {
  const set = useSetAtom(reqAtom);
  return (o: Omit<Req, "resolve">) => new Promise<boolean>((resolve) => set({ ...o, resolve }));
}

/** Mount once. Native <dialog> modal gives focus trap + Esc; focus lands on Cancel for safe defaults. */
export function ConfirmHost() {
  const req = useAtomValue(reqAtom);
  const set = useSetAtom(reqAtom);
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (req && !d.open) { back.current = document.activeElement; d.showModal(); d.querySelector<HTMLButtonElement>("[data-cancel]")?.focus(); }
    if (!req && d.open) d.close();
  }, [req]);

  const done = (ok: boolean) => {
    req?.resolve(ok);
    set(null);
    (back.current as HTMLElement | null)?.focus?.();
  };

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="si-confirm-title"
      aria-describedby={req?.body ? "si-confirm-body" : undefined}
      onCancel={(e) => { e.preventDefault(); done(false); }}
      onKeyDown={(e) => {
        // Keep Tab inside the dialog (native <dialog> lets focus escape to the browser chrome).
        if (e.key !== "Tab") return;
        const f = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled])")];
        if (!f.length) return;
        const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }}
      onClick={(e) => e.target === ref.current && done(false)}
      className="m-auto w-[min(92vw,380px)] bg-transparent p-0 text-white backdrop:bg-[rgba(3,6,15,.82)] backdrop:backdrop-blur-sm"
    >
      {req && (
        <div className="si-panel si-glow-box si-rise rounded-[var(--si-radius)] p-4">
          <div className="flex items-start gap-3">
            {req.danger && <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0 text-[#ff6b6b]" />}
            <div>
              <h2 id="si-confirm-title" className="si-display si-metal text-sm font-bold">{req.title}</h2>
              {req.body && <p id="si-confirm-body" className="mt-1.5 text-xs text-[var(--si-dim)]">{req.body}</p>}
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Btn data-cancel variant="ghost" size="sm" className="flex-1" onClick={() => done(false)}>{req.cancel ?? "Cancel"}</Btn>
            <Btn variant={req.danger ? "danger" : "primary"} size="sm" className="flex-1" onClick={() => done(true)}>{req.confirm ?? "OK"}</Btn>
          </div>
        </div>
      )}
    </dialog>
  );
}
