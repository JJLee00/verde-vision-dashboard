"use client";

// Which theme the 3D view has. It's this browser's own choice, and it stays.
// The plan has no themes: it's one drawing, the same for everybody.

import { useSyncExternalStore } from "react";
import type { ViewLook } from "@/lib/viewer/light/layer";

/** The themes there are, in the picker's order. The first is the one a
 *  browser starts with. Each one's picture is the sample yard in it. */
export const LOOKS: { id: ViewLook; name: string; line: string; picture: string }[] = [
  { id: "light", name: "Late light", line: "Low sun, long shadows", picture: "/looks/light.webp" },
  { id: "pencil", name: "Pencil", line: "Colored pencil on paper", picture: "/looks/pencil.webp" },
  { id: "desert", name: "Painted desert", line: "Flat color, sharp shade", picture: "/looks/desert.webp" },
];

const STORE = "vv.design-look.v1";
const heard = new Set<() => void>();
let chosen: ViewLook | null = null;

const read = (): ViewLook => {
  if (!chosen) {
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(STORE);
    } catch {}
    chosen = LOOKS.find((l) => l.id === kept)?.id ?? LOOKS[0].id;
  }
  return chosen;
};
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
const choose = (look: ViewLook) => {
  chosen = look;
  try {
    localStorage.setItem(STORE, look);
  } catch {}
  heard.forEach((f) => f());
};

export function useLook(): [ViewLook, (look: ViewLook) => void] {
  return [useSyncExternalStore(listen, read, () => LOOKS[0].id), choose];
}
