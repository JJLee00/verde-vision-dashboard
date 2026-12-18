"use client";

import { readQueue } from "./queue/client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const origin = "http://localhost:4319";
type Plant = {
  key: string; name: string; botanicalName: string | null; thumbnail: string;
  category: string; matureHeightFt?: number; matureWidthFt?: number;
};
type Status = "checking" | "library" | "connecting" | "ready" | "offline" | "locked";
const action = "rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-white hover:bg-accent-dim";
const field = "w-full rounded-xl border border-edge bg-card-hover px-4 py-3 text-sm";

export function Studio({ plants }: { plants: Plant[] }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<Status>("checking");
  const [query, search] = useState("");
  const [plant, select] = useState<Plant>();
  const [name, rename] = useState("");
  const [notes, edit] = useState("");
  const [copied, message] = useState("");
  const [posting, setPosting] = useState(false);
  const ticket = useRef({ text: "", id: "" });
  async function submitDraft() {
    const text = JSON.stringify([name,notes]);
    if (ticket.current.text !== text) ticket.current = { text, id: crypto.randomUUID() };
    setPosting(true);
    try {
      await readQueue("", { op:"draft", id:ticket.current.id, name, brief:notes });
      message("Saved to the greenhouse. Start the build from the queue.");
    } catch { message("Could not confirm delivery. Check the queue or retry."); }
    finally { setPosting(false); }
  }
  const [attempt, retry] = useState(0);
  const [section, setSection] = useState("workbench");

  useEffect(() => {
    let active = true;
    async function verify() {
      const response = await fetch("/api/terra/access", {
        cache: "no-store", signal: AbortSignal.timeout(8000),
      }).catch(() => null);
      if (!active) return;
      if (response?.status !== 204) setStatus("locked");
      else setStatus(s => s === "checking" ? "connecting" : s);
    }
    function onReady(event: MessageEvent) {
      if (event.origin === origin && event.source === frame.current?.contentWindow &&
          event.data === "terra:ready") setStatus(s => s === "connecting" || s === "offline" ? "ready" : s);
    }
    window.addEventListener("message", onReady);
    window.addEventListener("focus", verify);
    void verify();
    const timer = window.setInterval(verify, 60000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("message", onReady);
      window.removeEventListener("focus", verify);
    };
  }, []);

  useEffect(() => {
    if (status !== "connecting") return;
    const timer = window.setTimeout(() => setStatus(s => s === "connecting" ? "offline" : s), 6500);
    return () => clearTimeout(timer);
  }, [status]);

  const results = plants.filter(p =>
    [p.name, p.botanicalName, p.category].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const brief = [name.trim(), plant?.botanicalName, notes.trim()].filter(Boolean).join("\n");
  const local = status === "connecting" || status === "ready" || status === "offline";
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between border-b border-rule bg-card px-4 py-3 text-sm sm:px-8">
        <Link href="/dashboard" className="text-accent">← Dashboard</Link>
        <span className="hidden font-serif text-2xl sm:block">Terra</span>
        <Link href="/dashboard/terra/queue" className="text-accent">Greenhouse</Link>
        {local ? <button onClick={() => setStatus("library")} className="text-accent">Briefs</button> :
          <span aria-hidden="true" />}
      </header>
      {status === "locked" && <a className="m-auto underline" href="/dashboard/terra">Check your sign-in again</a>}
      {status === "checking" && <p className="m-auto">Checking access…</p>}
      {local && <>
        {status === "connecting" && <p className="m-auto" role="status">Connecting to Terra on this Mac…</p>}
        <iframe key={attempt} ref={frame} title="Terra plant studio"
          className={status === "ready" ? "min-h-0 w-full flex-1 border-0" : "invisible absolute inset-0 h-full w-full"}
          allow="microphone; loopback-network; local-network-access" referrerPolicy="origin"
          src={origin + "/dashboard-studio#" + section} />
      </>}
      {status === "offline" && (
        <div className="m-auto max-w-md p-6 text-center" role="status">
          <h1 className="font-serif text-3xl">Connect to Terra</h1>
          <p className="my-5 text-sm leading-relaxed text-muted">
            Open Terra on this Mac and allow device access if your browser asks.
            On another device, open the Greenhouse to manage builds.
          </p>
          <button className={action} onClick={() => { retry(n => n + 1); setStatus("connecting"); }}>Retry</button>
          <a className="ml-5 text-sm underline" href={origin + "/#" + section} target="_blank" rel="noreferrer">Open directly</a>
        </div>
      )}
      {status === "library" &&
        <div className="mx-auto w-full max-w-7xl overflow-y-auto px-5 py-8 sm:px-10">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-5">
            <div>
              <h1 className="font-serif text-5xl">Briefs</h1>
              <p className="mt-2 text-sm text-muted">Prepare a brief here. Open the workbench on your Mac to build it.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              {["workbench", "queue"].map(s => <button key={s} className={s === "workbench" ? action : "rounded-full border border-accent px-5 py-2 text-sm text-accent"}
                onClick={() => { setSection(s); setStatus("connecting"); }}>
                {s === "workbench" ? "Open Mac workbench" : "Mac queue"}</button>)}
            </div>
          </div>
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <section className="rounded-2xl border border-rule bg-card p-6 lg:sticky lg:top-0 lg:col-start-2 lg:row-start-1">
              <h2 className="font-serif text-3xl">Plant brief</h2>
              {plant && <p className="my-2 text-sm italic text-muted">{plant.botanicalName} · {plant.matureHeightFt}′ tall × {plant.matureWidthFt}′ wide</p>}
              <label className="my-4 block text-sm">Plant name
                <input className={field + " mt-2"} disabled={posting} maxLength={120} value={name} placeholder="New or existing plant"
                  onChange={e => { rename(e.target.value); select(undefined); message(""); }} />
              </label>
              <label className="block text-sm">Model notes
                <textarea rows={5} className={field + " mt-2"} disabled={posting} maxLength={4000} value={notes} placeholder="Shape, dimensions, foliage and reference details…"
                  onChange={e => { edit(e.target.value); message(""); }} />
              </label>
              <p className="my-4 text-xs leading-relaxed text-muted">Add a draft to the greenhouse to see it on other devices. Builds start separately.</p>
              {name.trim() && <div className="flex flex-wrap items-center gap-4">
                <button className={action} disabled={posting} onClick={submitDraft}>Add to greenhouse</button>
                <a className={action} href={"data:text/plain;charset=utf-8," + encodeURIComponent(brief)} download="Terra-brief.txt">Download brief</a>
                <button className="text-sm underline" onClick={async () => {
                  try { await navigator.clipboard.writeText(brief); message("Brief copied"); }
                  catch { message("Clipboard unavailable. Download your brief instead."); }
                }}>Copy brief</button>
              </div>}
              <p role="status" className="mt-2 text-sm">{copied}</p>
            </section>
            <section className="lg:col-start-1 lg:row-start-1">
              <h2 className="mb-3 font-serif text-3xl">Plant library <span className="text-lg text-muted">({results.length})</span></h2>
              <input className={field} type="search" aria-label="Search plants" placeholder="Search by name or plant type" value={query} onChange={e => search(e.target.value)} />
              {!results.length && <p className="my-6">No match. Enter a new plant name in your brief.</p>}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {results.map(p => <button key={p.key} aria-pressed={plant?.key === p.key}
                  className="rounded-xl border border-rule bg-card p-3 text-left hover:bg-card-hover aria-pressed:ring-2 aria-pressed:ring-accent"
                  onClick={() => { select(p); rename(p.name); message(""); }}>
                  <Image alt="" src={"/plants/" + p.thumbnail + ".webp"} width={180} height={140} unoptimized className="h-32 w-full object-contain" />
                  <span className="mt-2 block text-sm font-medium">{p.name}</span>
                  <span className="text-xs italic text-muted">{p.botanicalName}</span>
                </button>)}
              </div>
            </section>
          </div>
        </div>}
    </div>
  );
}
