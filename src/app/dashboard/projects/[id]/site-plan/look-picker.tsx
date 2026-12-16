"use client";

// The 3D view's theme: a ruled line with its name on, like the list's total
// across the page, that opens a gallery of them. It changes as it's picked
// and the gallery stays open, so two can be told apart by going back and
// forth. The button's the same however many there are.

import { useEffect, useRef, useState } from "react";
import type { ViewLook } from "@/lib/viewer/light/layer";
import { Scroller } from "./floating";
import { LOOKS } from "./look";

const ACROSS = 2;

export function LookPicker({
  look,
  onLook,
  inBar = false,
}: {
  look: ViewLook;
  onLook: (look: ViewLook) => void;
  /** In the top bar, where that's still up: on one line with the rest of it. */
  inBar?: boolean;
}) {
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
      className="relative z-10"
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "Escape") {
          // Not the yard's Escape too, which lets go of what's picked.
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
          return;
        }
        const step = { ArrowRight: 1, ArrowDown: ACROSS, ArrowLeft: -1, ArrowUp: -ACROSS }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        const to = at + step;
        if (to < 0 || to >= LOOKS.length) return;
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
        title="Change the 3D view's theme"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) requestAnimationFrame(() => cards.current[at]?.focus({ preventScroll: true }));
        }}
        className={`group flex items-center whitespace-nowrap text-ink ${inBar ? "gap-2 py-1" : "vv-theme-line w-full justify-between pt-2.5"}`}
      >
        <span className="text-sm font-semibold">Theme</span>
        <span className={`flex items-center gap-2 font-serif leading-none ${inBar ? "text-lg" : "text-[22px]"}`}>
          {LOOKS[at].name}
          <svg aria-hidden width={11} height={11} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="opacity-70 transition-opacity group-hover:opacity-100">
            <path d={open ? "M2 6.5 5 3.5 8 6.5" : "M2 3.5 5 6.5 8 3.5"} />
          </svg>
        </span>
      </button>
      {open && (
        <div role="dialog" aria-label="3D theme" className="vv-looks absolute -left-2 top-full mt-2.5 flex w-[288px] flex-col rounded-2xl border border-rule bg-card p-2 shadow-xl">
          <Scroller>
            <div role="radiogroup" aria-label="3D theme" className="grid grid-cols-2 gap-0.5">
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
                    title={l.line}
                    onClick={() => onLook(l.id)}
                    className={`rounded-[11px] p-[5px] text-left -outline-offset-1 transition focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-accent/13" : "hover:bg-card-hover"}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={l.picture} alt="" width={125} height={81} className={`vv-looks-picture block h-[81px] w-full rounded-[7px] object-cover ${on ? "shadow-[0_0_0_2px_var(--accent)]" : "shadow-[0_0_0_1px_var(--rule)]"}`} />
                    <span className="mt-1.5 block font-serif text-[14.5px] leading-tight text-ink">{l.name}</span>
                  </button>
                );
              })}
            </div>
          </Scroller>
        </div>
      )}
    </div>
  );
}
