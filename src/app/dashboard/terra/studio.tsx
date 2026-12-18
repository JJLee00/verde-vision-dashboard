"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { relayTerra } from "./voice-bridge";

const mac = "http://localhost:4319";
export function Studio() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [source, setSource] = useState("");
  const [locked, lock] = useState(false);
  const [ready, show] = useState(false);

  useEffect(() => {
    let active = true;
    const hash = location.hash === "#queue" ? "#queue" : "#workbench";
    const hosted = "/api/terra/workspace" + hash;
    let timeout: number | undefined;
    function connected(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow ||
          event.origin !== new URL(frame.current.src).origin) return;
      if (event.data?.type === "terra:request" && event.ports.length===1) {
        void relayTerra(event.ports[0],event.data.body,event.data.queue===true);
        return;
      }
      if (event.data !== "terra:ready") return;
      clearTimeout(timeout);
      show(true);
    }
    async function open() {
      // Only try a local studio where browser access has already been granted.
      const permissions = await Promise.all(["loopback-network","local-network-access"].map(async name => {
        try { return (await navigator.permissions.query({ name: name as PermissionName })).state; }
        catch { return undefined; }
      }));
      if (!active) return;
      if (permissions.includes("granted") && location.hostname === "dashboard.useverdevision.com") {
        setSource(mac + "/dashboard-studio" + hash);
        timeout = window.setTimeout(() => setSource(hosted), 4000);
      } else setSource(hosted);
    }
    async function verify() {
      const response = await fetch("/api/terra/access", { cache:"no-store", signal:AbortSignal.timeout(8000) }).catch(()=>null);
      if (active && response?.status !== 204) lock(true);
    }
    window.addEventListener("message", connected);
    window.addEventListener("focus", verify);
    const interval = window.setInterval(verify,60000);
    void open();
    return () => {
      active = false;
      clearTimeout(timeout);
      clearInterval(interval);
      window.removeEventListener("message", connected);
      window.removeEventListener("focus", verify);
    };
  }, []);
  return <div className="fixed inset-0 bg-[#f4edd9] text-[#52452e]">
    <Link href="/dashboard" className="absolute left-3 top-3 z-10 rounded-full bg-[#f4edd9]/85 px-3 py-1.5 text-xs hover:underline">← Dashboard</Link>
    {locked ? <p className="grid h-full place-items-center">Reopen Terra from the dashboard to sign in.</p> :
      source && <iframe ref={frame} key={source} src={source} title="Terra plant studio"
        allow="microphone; loopback-network; local-network-access" referrerPolicy="origin"
        className="h-full w-full border-0" style={{visibility:ready || source.startsWith("/") ? "visible" : "hidden"}} />}
  </div>;
}
