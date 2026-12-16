"use client";

// The 3D view with no panels round it, for a theme that's one picture from
// edge to edge: the project's name and whatever's picked at the top left,
// the list and its total at the top right, each straight on the yard. The
// yard fades out behind the words, so they can be read over any of it.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

/** The canvas past the part the view is framed in (LivingBlueprint's `beyond`). */
export type Beyond = { top: number; right: number };

const WIDE = "(min-width:1120px) and (min-height:620px)";
const hear = (f: () => void) => {
  const q = matchMedia(WIDE);
  q.addEventListener("change", f);
  return () => q.removeEventListener("change", f);
};
/** Whether the window has room for words beside the yard. */
export const useWide = () => useSyncExternalStore(hear, () => matchMedia(WIDE).matches, () => false);

/** The same value, `ms` behind. */
export function useLate<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return ms ? late : value;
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

export function Floating({
  top,
  foot,
  name,
  onLeave,
  tabs,
  place,
  picked,
  saving,
  children,
}: {
  /** How far the page's top is above this one's box. */
  top: number;
  /** What the bar along the bottom takes up. */
  foot: number;
  name: string;
  onLeave: () => void;
  tabs: React.ReactNode;
  place: React.ReactNode;
  /** The house or the surface being worked on. */
  picked: React.ReactNode;
  saving: React.ReactNode;
  /** The list. */
  children: React.ReactNode;
}) {
  const reach = { top: 20 - top, maxHeight: `calc(100% + ${top - foot - 28}px)` };
  // Two lines of a usual name; a long one is set smaller, to stay near that.
  const size = name.length > 44 ? 22 : name.length > 26 ? 28 : 36;
  return (
    <>
      <div className="vv-float vv-float-left" style={reach}>
        <button type="button" onClick={onLeave} className="self-start text-[13px] font-semibold text-muted transition hover:text-ink">
          ← Project
        </button>
        <h1 title={name} style={{ fontSize: size }}>
          {name}
        </h1>
        <div className="-ml-2 mt-2">{tabs}</div>
        <div className="mt-2">{place}</div>
        {picked && <Scroller className="vv-picked mt-4">{picked}</Scroller>}
      </div>
      <div className="vv-float vv-float-right" style={reach}>
        <div className="vv-saving">{saving}</div>
        <aside aria-label="In this design">{children}</aside>
      </div>
    </>
  );
}
