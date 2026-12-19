"use client";
import { useEffect, useSyncExternalStore } from "react";
import { registerTerra, installed } from "@/lib/register-terra";
import type { TerraPlant } from "@/lib/terra-models";

const listeners = new Set<() => void>();
function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}

// Install new models before mounting an editor, without resetting an existing
// editor (and any unsaved edits) when the same catalog is refreshed.
export function TerraDesign({entries,children}:{entries:TerraPlant[]; children:React.ReactNode}) {
  const ready = useSyncExternalStore(subscribe,
    () => entries.every(e=>(installed.get(e.plant.key) ?? 0) >= (e.revision ?? 1)),
    () => entries.length === 0);
  useEffect(()=>{
    if (ready) return;
    registerTerra(entries);
    listeners.forEach(update=>update());
  },[entries,ready]);
  if (!ready && !entries.every(e=>installed.has(e.plant.key))) return <p role="status">Loading plant models…</p>;
  return children;
}
