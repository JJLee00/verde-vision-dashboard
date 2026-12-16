"use client";

// The 3D view with no panels round it, one picture from edge to edge: the
// project's name and whatever's picked at the top left, the list and its
// total at the top right, each straight on the yard. The view's told where
// the words are and fades the yard out behind them (`quiet`), so they're
// read on the theme's own paper wherever the yard's been moved to.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CameraHandle } from "@/lib/viewer/LivingBlueprint";

/** The canvas past the part the view is framed in (LivingBlueprint's `beyond`). */
export type Beyond = { top: number; right: number };

/** Whether the window's as big as this: false till the page is up. */
const roomFor = (size: string) => {
  const hear = (f: () => void) => {
    const q = matchMedia(size);
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  };
  return () => useSyncExternalStore(hear, () => matchMedia(size).matches, () => false);
};
/** Room for words beside the yard. */
export const useWide = roomFor("(min-width:1120px) and (min-height:620px)");
/** Room for them beside the bar too, when it isn't the whole page wide. */
export const useWider = roomFor("(min-width:1440px)");

/* Whether the list's folded away, down to its total. It's this browser's own
   choice, like the theme, and it stays. */
const STORE = "vv.design-list.v1";
const heard = new Set<() => void>();
let folded: boolean | null = null;
const isFolded = () => {
  if (folded == null) {
    folded = false;
    try {
      folded = localStorage.getItem(STORE) === "folded";
    } catch {}
  }
  return folded;
};
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
const fold = (to: boolean) => {
  folded = to;
  try {
    localStorage.setItem(STORE, to ? "folded" : "open");
  } catch {}
  heard.forEach((f) => f());
};
export function useFolded(): [boolean, (to: boolean) => void] {
  return [useSyncExternalStore(listen, isFolded, () => false), fold];
}

/** How much of the page is above the 3D view's own box, and to its right. */
export function useBeyond(): [React.RefObject<HTMLElement | null>, Beyond] {
  const box = useRef<HTMLElement>(null);
  const [beyond, setBeyond] = useState<Beyond>({ top: 0, right: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    const page = el?.closest<HTMLElement>(".vv-page");
    if (!el || !page) return;
    const measure = () => {
      const [a, b] = [el.getBoundingClientRect(), page.getBoundingClientRect()];
      const [top, right] = [Math.round(a.top - b.top), Math.round(b.right - a.right)];
      setBeyond((was) => (was.top === top && was.right === right ? was : { top, right }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(page);
    return () => ro.disconnect();
  }, []);
  return [box, beyond];
}

/** A column that scrolls, and fades out at an end there's more past. */
export function Scroller({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = () => {
      el.toggleAttribute("data-above", el.scrollTop > 2);
      el.toggleAttribute("data-below", el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    };
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, []);
  return (
    <div ref={box} className={`vv-scroller ${className}`}>
      <div>{children}</div>
    </div>
  );
}

/** What folds away to nothing; `grows` for what takes all the room there is,
 *  and scrolls past that. */
export function Folding({ folded, grows = false, children }: { folded: boolean; grows?: boolean; children: React.ReactNode }) {
  return (
    <div className="vv-folds" data-grows={grows || undefined} data-folded={folded || undefined} inert={folded}>
      {grows ? <Scroller>{children}</Scroller> : <div>{children}</div>}
    </div>
  );
}

/** Past any edge of the page. */
const OFF = 4000;

export function Floating({
  top,
  foot,
  name,
  onLeave,
  theme,
  place,
  picked,
  saving,
  hint,
  view,
  children,
}: {
  /** How far the page's top is above this one's box. */
  top: number;
  /** What the bar along the bottom takes up. */
  foot: number;
  name: string;
  onLeave: () => void;
  /** The button that changes the theme. */
  theme: React.ReactNode;
  place: React.ReactNode;
  /** The house or the surface being worked on. */
  picked: React.ReactNode;
  saving: React.ReactNode;
  /** What can be done in the view, at its bottom left. */
  hint: React.ReactNode;
  view: React.RefObject<CameraHandle | null>;
  /** The list. */
  children: React.ReactNode;
}) {
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const low = useRef<HTMLParagraphElement>(null);
  const hinted = hint != null;
  useEffect(() => {
    const at = view.current;
    const say = () => {
      const [a, b, c] = [left, right, low].map((r) => r.current?.getBoundingClientRect());
      // Each runs on to the page's own edges: nothing shows between.
      view.current?.quiet([
        a ? [-OFF, -OFF, a.right, a.bottom] : null,
        b ? [b.left, -OFF, OFF, b.bottom] : null,
        c ? [-OFF, c.top, c.right, OFF] : null,
      ]);
    };
    say();
    const ro = new ResizeObserver(say);
    for (const r of [left, right, low]) if (r.current) ro.observe(r.current);
    const page = left.current?.closest(".vv-page");
    if (page) ro.observe(page);
    return () => {
      ro.disconnect();
      at?.quiet([null, null, null]);
    };
  }, [view, top, foot, hinted]);

  const reach = { top: 20 - top, maxHeight: `calc(100% + ${top - foot - 28}px)` };
  // Two lines of a usual name; a long one is set smaller, to stay near that.
  const size = name.length > 44 ? 0.62 : name.length > 26 ? 0.8 : 1;
  return (
    <>
      <div ref={left} className="vv-float vv-float-left" style={reach}>
        <button type="button" onClick={onLeave} className="self-start text-[13px] font-semibold text-muted transition hover:text-ink">
          ← Project
        </button>
        <h1 title={name} style={{ "--size": size } as React.CSSProperties}>
          {name}
        </h1>
        <div className="mt-1.5">{place}</div>
        <div className="vv-theme mt-3">{theme}</div>
        {picked && <Scroller className="vv-picked mt-4">{picked}</Scroller>}
      </div>
      <div ref={right} className="vv-float vv-float-right" style={reach}>
        <div className="vv-saving">{saving}</div>
        <aside aria-label="In this design">{children}</aside>
      </div>
      {hinted && (
        <p ref={low} className="vv-float vv-float-low" style={{ bottom: foot + 12 }}>
          {hint}
        </p>
      )}
    </>
  );
}
