"use client";
import { useEffect, useSyncExternalStore } from "react";
import { registerTerra } from "@/lib/register-terra";
import { terraMeshes, type TerraPlant } from "@/lib/terra-models";

const listeners = new Set<() => void>();
function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}

// Install new models before mounting an editor, without resetting an existing
// editor (and any unsaved edits) when the same catalog is refreshed.
export function TerraDesign({entries,children}:{entries:TerraPlant[]; children:React.ReactNode}) {
  const ready = useSyncExternalStore(subscribe,
    () => entries.every(e=>Object.keys(e.models).every(n=>terraMeshes.has(n))),
    () => entries.length === 0);
  useEffect(()=>{
    if (ready) return;
    registerTerra(entries);
    listeners.forEach(update=>update());
  },[entries,ready]);
  if (!ready) return <p role="status">Loading plant models…</p>;
  return children;
}
