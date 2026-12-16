"use client";

// The 3D view's theme, picked from pictures of each. It changes as it's
// picked and stays open, so two can be told apart by going back and forth.

import { useEffect, useRef, useState } from "react";
import type { ViewLook } from "@/lib/viewer/light/layer";
import { CheckIcon } from "./icons";
import { LOOKS } from "./look";

export function LookPicker({ look, onLook }: { look: ViewLook; onLook: (look: ViewLook) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const cards = useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.max(0, LOOKS.findIndex((l) => l.id === look));

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "Escape") {
          // Not the yard's Escape too, which lets go of what's picked.
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
          return;
        }
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        const to = (at + step + LOOKS.length) % LOOKS.length;
        onLook(LOOKS[to].id);
        cards.current[to]?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Theme: ${LOOKS[at].name}`}
        title="The 3D view's theme"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) requestAnimationFrame(() => cards.current[at]?.focus({ preventScroll: true }));
        }}
        className={`flex items-center gap-2 whitespace-nowrap rounded-full border border-rule-strong py-1 pl-1 pr-3 text-sm font-semibold text-body shadow-md transition hover:text-ink ${open ? "bg-card-hover text-ink" : "bg-card/95"}`}
      >
        <span aria-hidden className="h-8 w-8 rounded-full border border-rule bg-cover" style={{ backgroundImage: `url(${LOOKS[at].picture})`, backgroundPosition: "58% 60%", backgroundSize: "190%" }} />
        {LOOKS[at].name}
        <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={`opacity-60 transition ${open ? "rotate-180" : ""}`}>
          <path d="M2.5 4.5L6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <div role="dialog" aria-label="3D theme" className="vv-looks absolute -left-2 top-full mt-2 w-max -translate-x-1/2 rounded-2xl border border-rule-strong bg-card p-3 shadow-xl">
          <div role="radiogroup" aria-label="3D theme" className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${Math.min(3, LOOKS.length)}, 172px)` }}>
            {LOOKS.map((l, i) => {
              const on = i === at;
              return (
                <button
                  key={l.id}
                  ref={(el) => {
                    cards.current[i] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => onLook(l.id)}
                  className={`flex flex-col rounded-xl border p-1.5 text-left outline-offset-2 transition focus-visible:outline-2 focus-visible:outline-accent ${
                    on ? "border-accent bg-accent/8 shadow-[0_0_0_1px_var(--accent)]" : "border-rule hover:border-rule-strong hover:bg-card-hover"
                  }`}
                >
                  <span className="relative block w-full overflow-hidden rounded-lg border border-rule">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={l.picture} alt="" width={160} height={104} className="block h-[104px] w-full object-cover" />
                    {on && (
                      <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-accent text-white shadow">
                        <CheckIcon size={13} />
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block px-1 font-serif text-[15px] leading-tight text-ink">{l.name}</span>
                  <span className="block px-1 pb-0.5 text-[11px] leading-snug text-muted">{l.line}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 px-1 text-[11px] text-muted">Only your 3D view changes. The blueprint stays the same.</p>
        </div>
      )}
    </div>
  );
}
