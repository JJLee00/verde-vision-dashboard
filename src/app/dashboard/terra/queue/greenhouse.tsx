"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { readQueue, type Command, type Plant, type Queue } from "./client";

const button = "rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-dim disabled:opacity-50";
const field = "my-2 block w-full rounded-xl border border-edge bg-card-hover px-4 py-3 text-sm";
const eyebrow = "text-[0.66rem] font-semibold uppercase tracking-[0.18em] text-accent";
const actions = { first: "Move up", remove: "Remove", start: "Start on Mac" };

export function Greenhouse() {
  const [queue, setQueue] = useState<Queue>();
  const [error, report] = useState("");
  const [confirm, setConfirm] = useState<{ op: "start" | "remove"; id: string; version: string }>();
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [name, rename] = useState("");
  const [notes, edit] = useState("");
  const [locked, lock] = useState(false);
  const ticket = useRef({ text: "", id: "" });
  const latest = useRef(0);
  const version = useRef("");
  const posting = useRef(false);
  const refresh = useCallback(async (cmd?: Command) => {
    if (posting.current) return;
    const seq = ++latest.current;
    if (cmd) { posting.current = true; setSaving(true); }
    setLoading(true);
    try {
      const data = await readQueue(version.current, cmd);
      if (seq !== latest.current) return;
      version.current = data.version || "";
      setQueue(old => ({ ...data, board: data.board ?? old?.board ?? null }));
      if (cmd?.op === "draft") {
        rename(""); edit(""); ticket.current = { text: "", id: "" };
      }
      if (cmd) report("");
      else report(old => old.startsWith("Connection") ? "" : old);
    } catch (e) {
      if (seq !== latest.current) return;
      const code = e instanceof Error ? e.message : "";
      if (code === "403" || code === "401") { lock(true); setQueue(undefined); }
      else if (code === "409") report("The queue changed or the Mac is unavailable. Check the latest order before retrying.");
      else report(cmd ? "Delivery unconfirmed. Check the queue before retrying." : "Connection lost. Showing the last update.");
    } finally {
      if (cmd) { posting.current = false; setSaving(false); }
      if (seq === latest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (locked) return;
    function poll() { if (!document.hidden) void refresh(); }
    const first = window.setTimeout(poll, 0);
    const timer = window.setInterval(poll, 15000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh, locked]);

  const board = queue?.board;
  const waiting = board?.waiting ?? [];
  const pending = queue?.inbox.filter(c => !c.result) ?? [];
  const online = queue?.online && !error.startsWith("Connection");
  const busy = saving || !online || pending.length > 0;
  const working = board?.active.some(p => ["pending","running"].includes(p.state));

  function change(op: keyof typeof actions, p: Plant) {
    if (busy || !queue) return;
    if (op !== "first" && (confirm?.id !== p.id || confirm.op !== op || confirm.version !== queue.version)) {
      setConfirm({ op, id: p.id, version: queue.version });
      return;
    }
    setConfirm(undefined);
    void refresh({ id: crypto.randomUUID(), op, target: p.id, version: queue.version });
  }

  if (locked) return <a className="block p-10 underline" href="/dashboard/terra/queue">Check your sign-in</a>;
  return <div className="min-h-dvh">
    <header className="flex items-center justify-between border-b border-rule bg-card px-5 py-3 text-sm text-accent sm:px-10">
      <Link href="/dashboard">← Dashboard</Link>
      <span className="font-serif text-2xl text-ink">Terra</span>
      <Link href="/dashboard/terra">Workbench →</Link>
    </header>
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-10 sm:py-12">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-serif text-5xl tracking-tight sm:text-6xl">Greenhouse</h1>
        <div className="flex items-center gap-4">
          <div role="status" className="text-sm">
            <span className={online ? "text-accent" : "text-clay"}>● </span>
            {!queue ? "Checking Mac…" : !online ? "Mac offline" : board?.paused ? "Mac paused" : working ? "Mac working" : "Mac online"}
            <p className="mt-1 text-xs text-muted">{queue?.seen ? "Last contact " + new Date(queue.seen).toLocaleString() : "Waiting for the first sync"}</p>
          </div>
          <button disabled={loading} onClick={() => void refresh()} className="rounded-full border border-edge px-3 py-2 text-xs disabled:opacity-50">Refresh</button>
        </div>
      </div>
      {error && <p role="alert" className="mb-4 text-sm text-clay">{error} <button className="underline" onClick={() => report("")}>Dismiss</button></p>}
      {queue?.inbox.filter(c => c.result).map(c => <p key={c.id} role="alert" className="mb-3 text-sm text-clay">{c.result}</p>)}
      <div className="grid items-start gap-7 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-7">
          <section>
            <div className="mb-4 flex items-center justify-between border-b border-rule pb-3">
              <h2 className="font-serif text-3xl">Build queue</h2>
              <span className={eyebrow}>{waiting.length} waiting</span>
            </div>
            {board?.active.map(p => <div key={p.id} className="mb-3 rounded-xl bg-accent px-5 py-4 text-white">
              <p className="text-xs uppercase tracking-widest">{p.state === "blocked" ? "Needs attention on Mac" : p.state === "running" ? "Building" : "Released"}</p>
              <p className="mt-1 font-serif text-2xl">{p.name}</p>
            </div>)}
            <ol>{waiting.map((p,i) => <li key={p.id} className="flex items-start gap-4 border-b border-rule py-5">
              <span className="font-serif text-2xl text-clay">{String(i+1).padStart(2,"0")}</span>
              <div className="min-w-0 flex-1">
                <h3 className="break-words font-serif text-2xl">{p.name}</h3>
                {p.brief && <p className="my-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted">{p.brief}</p>}
                {confirm?.id === p.id && confirm.version === queue?.version ?
                  <div className="mt-3 rounded-xl border border-edge bg-card p-4 text-sm">
                    <p className="mb-4 leading-relaxed">{confirm.op === "start"
                      ? "Start this build on your Mac using your Codex allowance? Only saved instructions will be used."
                      : "Archive this draft and remove it from the queue on all devices?"}</p>
                    <button className={button} disabled={busy || (confirm.op === "start" && (board?.paused || working))}
                      onClick={() => change(confirm.op, p)}>
                      {confirm.op === "start" ? "Confirm build" : "Archive draft"}
                    </button>
                    <button className="ml-4 text-muted" onClick={() => setConfirm(undefined)}>Cancel</button>
                  </div> :
                <div className="mt-3 flex flex-wrap items-center gap-5 text-sm">
                  {i === 0 ? <button className={button} disabled={busy || board?.paused || working} onClick={() => change("start",p)}>Start on Mac</button> :
                    <button className="text-accent underline disabled:opacity-50" disabled={busy} onClick={() => change("first",p)}>Move to front</button>}
                  <button className="text-muted disabled:opacity-50" disabled={busy} onClick={() => change("remove",p)}>Remove</button>
                </div>}
              </div>
            </li>)}</ol>
            {pending.map(c => <div key={c.id} className="my-3 rounded-xl border border-dashed border-rule-strong p-4 text-sm" role="status">
              <strong>{c.name || actions[c.action as keyof typeof actions]}</strong> · Saved, waiting for Mac
            </div>)}
            {queue && !pending.length && !waiting.length && !board?.active.length &&
              <p className="py-4 text-sm text-muted">{board ? "No plants waiting. Add a plant to prepare your next build." : "Waiting for the Mac to send its first queue."}</p>}
          </section>
          {!!board?.ready.length && <section>
            <h2 className="mb-4 font-serif text-3xl">Ready for review</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {board.ready.map(p => <figure key={p.id} className="overflow-hidden rounded-2xl border border-rule bg-card">
                {p.image && <Image unoptimized width={320} height={240} src={"data:image/webp;base64," + p.image} className="aspect-[4/3] w-full object-contain" alt={p.name} />}
                <figcaption className="break-words p-4 text-sm font-medium"><span className={eyebrow}>V{p.version}</span><p>{p.name}</p></figcaption>
              </figure>)}
            </div>
          </section>}
        </div>
        <form className="rounded-2xl border border-rule bg-card p-6" onSubmit={e => {
          e.preventDefault();
          if (!name.trim() || saving) return;
          const text = JSON.stringify([name,notes]);
          if (ticket.current.text !== text) ticket.current = { text, id:crypto.randomUUID() };
          void refresh({ op:"draft", id:ticket.current.id, name, brief:notes });
        }}>
          <h2 className="mb-5 font-serif text-3xl">Add a plant</h2>
          <label className="block text-sm">Plant name
            <input className={field} required maxLength={120} value={name} disabled={saving} onChange={e=>rename(e.target.value)} placeholder="Desert marigold" />
          </label>
          <label className="mt-4 block text-sm">Build notes
            <textarea className={field} rows={4} maxLength={4000} value={notes} disabled={saving} onChange={e=>edit(e.target.value)} placeholder="Size, foliage, shape and color…" />
          </label>
          <p className="my-4 text-xs leading-relaxed text-muted">Drafts sync when the Mac checks in. Choose Start on Mac to release one plant at a time.</p>
          <button className={button + " w-full"} disabled={!name.trim() || saving}>{saving ? "Saving…" : "Add to queue"}</button>
        </form>
      </div>
    </div>
  </div>;
}
