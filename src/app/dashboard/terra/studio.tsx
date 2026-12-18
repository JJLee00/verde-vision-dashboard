"use client";

import { Editor, type Draft } from "./queue/editor";
import "./terra.css";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { readQueue, type Command, type Plant, type Queue } from "./queue/client";

const tabs = ["Workbench","Library","Queue","Departments"];
const departments = [
  ["Botanical research","Identify the species, growth habit, maturity and seasonal traits."],
  ["Geometry & structure","Shape stems, branches and leaves to match the plant’s silhouette."],
  ["Textures & materials","Match foliage, bark and flower color to the reference photos."],
  ["Performance optimization","Simplify geometry and textures for placement in the headset."],
  ["Independent realism review","Compare the model against references from multiple angles."],
  ["Verde Vision integration","Prepare the model, thumbnail, plan symbol and dashboard view."],
];
function seed(name:string) {
  if(/agave|aloe|yucca|succulent|rosette/i.test(name))return "rosette";
  if(/cactus|cacti|saguaro|barrel|prickly|cholla/i.test(name))return "cactus";
  if(/grass|rush|sedge|muhly/i.test(name))return "grass";
  return /tree|willow|palo|oak|mesquite|palm|acacia|olive/i.test(name)?"tree":"shrub";
}
type CatalogPlant = { key:string; name:string; botanicalName:string|null; thumbnail:string; category:string; matureHeightFt:number; matureWidthFt:number };
export function Studio({plants}:{plants:CatalogPlant[]}) {
  const [tab,select]=useState("Queue");
  const [draft,open]=useState<Draft>();
  const [focus,inspect]=useState("");
  const [local,connect]=useState(false);
  const [query,search]=useState("");
  const [photo,enlarge]=useState("");
  useEffect(()=>{
    function navigate(){
      const value=location.hash.slice(1).toLowerCase();
      select(tabs.find(t=>t.toLowerCase()===value)??"Queue");
      connect(false);
    }
    navigate();
    window.addEventListener("hashchange",navigate);
    return ()=>window.removeEventListener("hashchange",navigate);
  },[]);
  function newPlant(name="",prompt=""){open({name,prompt});}
  const [queue, setQueue] = useState<Queue>();
  const [error, report] = useState("");
  const [confirm, setConfirm] = useState<{ op: "start" | "remove"; id: string; version: string }>();
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [locked, lock] = useState(false);
  const latest = useRef(0);
  const version = useRef("");
  const posting = useRef(false);
  const refresh = useCallback(async (cmd?: Command) => {
    if (posting.current) return false;
    const seq = ++latest.current;
    if (cmd) { posting.current = true; setSaving(true); }
    setLoading(true);
    try {
      const data = await readQueue(version.current, cmd);
      if (seq !== latest.current) return false;
      version.current = data.version || "";
      setQueue(old => ({ ...data, board: data.board ?? old?.board ?? null }));
      if (cmd) report("");
      else report(old => old.startsWith("Connection") ? "" : old);
      return true;
    } catch (e) {
      if (seq !== latest.current) return false;
      const code = e instanceof Error ? e.message : "";
      if (code === "403" || code === "401") { lock(true); setQueue(undefined); }
      else if (code === "409") report("The queue changed or the Mac is unavailable. Check the latest order before retrying.");
      else report(cmd ? "Delivery unconfirmed. Check the queue before retrying." : "Connection lost. Showing the last update.");
      return false;
    } finally {
      if (cmd) { posting.current = false; setSaving(false); }
      if (seq === latest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (locked) return;
    function poll() { if (!document.hidden) void refresh(); }
    const first = window.setTimeout(poll, 0);
    const timer = window.setInterval(poll, 10000);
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

  function change(op: "start" | "first" | "remove", p: Plant) {
    if (busy || !queue) return;
    if (op !== "first" && (confirm?.id !== p.id || confirm.op !== op || confirm.version !== queue.version)) {
      setConfirm({ op, id: p.id, version: queue.version });
      return;
    }
    setConfirm(undefined);
    void refresh({ id: crypto.randomUUID(), op, target: p.id, version: queue.version });
  }

  if (locked) return <a className="block p-10 underline" href="/dashboard/terra">Check your sign-in</a>;
  const ready=board?.ready??[];
  const active=board?.active??[];
  const selected=waiting.find(p=>p.id===focus)??waiting[0];
  const current=ready.find(p=>p.id===focus)??ready[0];
  const catalog=plants.filter(p=>[p.name,p.botanicalName,p.category].join(" ").toLowerCase().includes(query.toLowerCase().trim()));
  const status=!queue?"Connecting…":!online?"Mac offline":board?.paused?"Mac paused":working?"Building on Mac":"Mac online";
  function details(p:Plant) {
    const first=p.id===waiting[0].id;
    const confirming=confirm?.id===p.id&&confirm.version===queue?.version;
    return <article className="tDetail">
      <div className="tRow"><small>{first?"Next to build":"Waiting"}</small>
        {p.editable&&<button className="tText" disabled={busy} onClick={()=>open({name:p.name,prompt:p.brief||"",plant:p,version:queue?.version})}>Edit plant</button>}</div>
      <h2>{p.name}</h2>
      {p.brief&&<p className="tNotes">{p.brief}</p>}
      {!!p.photos?.length&&<div className="tImages">{p.photos.map((src,i)=><div key={i}>
        <button aria-label={"Reference "+(i+1)} style={{backgroundImage:"url(data:image/webp;base64,"+src+")"}} onClick={()=>enlarge("data:image/webp;base64,"+src)}/>
      </div>)}</div>}
      {confirming?<div>
        <p>{confirm.op==="start"?"Build on the Mac using the saved prompt, photos and signed-in Codex allowance?":"Archive this draft and remove it from the shared queue?"}</p>
        <div className="tRow"><button className="tPrimary" disabled={busy || (confirm.op==="start" && (board?.paused||working))} onClick={()=>change(confirm.op,p)}>{confirm.op==="start"?"Confirm build":"Archive draft"}</button>
        <button onClick={()=>setConfirm(undefined)}>Cancel</button></div>
      </div>:<div className="tRow">
        {first?<button className="tPrimary" disabled={busy||board?.paused||working} onClick={()=>change("start",p)}>Start next plant</button>:
          <button className="tPrimary" disabled={busy} onClick={()=>change("first",p)}>Move to front</button>}
        <button className="tText" disabled={busy} onClick={()=>change("remove",p)}>Remove</button>
      </div>}
    </article>;
  }
  const reviews=<div className="tReviews">
    {ready.map(p=><button key={p.id} onClick={()=>{inspect(p.id);location.hash="workbench";}} aria-pressed={tab==="Workbench"&&p.id===current?.id}>
      {p.image&&<span style={{backgroundImage:"url(data:image/webp;base64,"+p.image+")"}}/>}
      <span>{p.name}</span><small>V{p.version}</small>
    </button>)}
  </div>;
  return <div className="terra">
    <header className="tHeader">
      <div className="tBrand"><Link href="/dashboard" aria-label="Return to dashboard" title="Dashboard">←</Link>Terra</div>
      <nav aria-label="Terra workspace">{tabs.map(t=><a key={t} aria-current={tab===t?"page":undefined} href={"#"+t.toLowerCase()}>{t}{t==="Queue"&&waiting.length>0?" ("+waiting.length+")":""}</a>)}</nav>
      <button className="tStatus" data-online={!!online} onClick={()=>void refresh()} aria-busy={loading} title={queue?.seen?"Refresh · Last contact "+new Date(queue.seen).toLocaleString():"Refresh"}>{status} ↻</button>
    </header>
    <div className="tBody">
      {error&&<p role="alert">{error} <button onClick={()=>report("")}>Dismiss</button></p>}
      {queue?.inbox.filter(c=>c.result).map(c=><p role="alert" key={c.id}>{c.result}</p>)}
      <div className="tRow tTitle"><h1>{tab==="Queue"?"Greenhouse":tab}</h1>
        <button className="tPrimary" onClick={()=>newPlant()}>＋ New plant</button></div>
      {pending.map(c=><p role="status" className="tPending" key={c.id}>{c.name||({first:"Move to front",remove:"Archive",start:"Build"}[c.action]||"Request")}{c.count?" · "+c.count+(c.count===1?" photo":" photos"):""} · Saved, waiting for Mac</p>)}
      {tab==="Queue"&&<>
        <section className="tScene" aria-label="Greenhouse bench">
          <div className="tBelt">
            {waiting.map((p,i)=><button key={p.id} className="tPot" aria-label={"Inspect "+p.name} aria-pressed={selected?.id===p.id}
              onClick={()=>{inspect(p.id);setConfirm(undefined);}} title={p.name} style={{backgroundImage:"url(/terra/clay-"+seed(p.name)+".webp)"}}>
              <span>{p.name}</span><b>{String(i+1).padStart(2,"0")}</b>
            </button>)}
            <button className="tAdd" aria-label="Add a plant to the bench" onClick={()=>newPlant()}>＋</button>
          </div>
        </section>
        {active.map(p=><div key={p.id} className="tRow tRunning"><strong>{p.name}</strong><span>{p.state==="blocked"?"Needs attention":p.state==="running"?"Building on Mac":"Released"}</span></div>)}
        <div className="tColumns">
          <section><div className="tRow"><h2>Build queue</h2><small>{waiting.length} waiting</small></div>
            {!waiting.length&&<p>{!queue?"Fetching queue…":!board?"Waiting for the Mac to sync.":"No plants waiting. Add a plant to the greenhouse."}</p>}
            {waiting.map((p,i)=><button className="tLine" key={p.id} aria-pressed={selected?.id===p.id}
              onClick={()=>{inspect(p.id);setConfirm(undefined);}}>
              <small>{String(i+1).padStart(2,"0")}</small><strong>{p.name}</strong>
              <span>{p.photos?.length? p.photos.length+" ref"+(p.photos.length>1?"s":""):""} ›</span>
            </button>)}
          </section>
          {selected?details(selected):<section><h2>Ready for review</h2>{reviews}{!ready.length&&<p>Finished builds appear here.</p>}</section>}
        </div>
        {selected&&ready.length>0&&<section className="tBottom"><h2>Ready for review</h2>{reviews}</section>}
      </>}
      {tab==="Library"&&<>
        <div className="tRow"><input type="search" placeholder="Search plants or species" aria-label="Search plants" value={query} onChange={e=>search(e.target.value)}/><small>{catalog.length} plants</small></div>
        <div className="tGrid">{catalog.map(p=><button key={p.key} onClick={()=>newPlant(p.name,p.botanicalName||"")}>
          <span className="tThumb" style={{backgroundImage:"url(/plants/"+p.thumbnail+".webp)"}}/>
          <strong>{p.name}</strong><em>{p.botanicalName}</em>
          <small>{p.matureHeightFt}′ tall · {p.matureWidthFt}′ wide</small>
        </button>)}</div>
        {!catalog.length&&<p>No matches. Use New plant to add a species.</p>}
      </>}
      {tab==="Departments"&&<div className="tDepartments">{departments.map(([name,text],i)=><article key={name}>
        <small>0{i+1}</small><h2>{name}</h2><p>{text}</p></article>)}</div>}
      {tab==="Workbench"&&<>
        <div className="tRow"><h2>Model review</h2>
          <button className="tText" onClick={()=>connect(!local)}>{local?"Return to shared review":"Open local Mac tools"}</button></div>
        {local?<><p>Requires Terra running on this computer. <a href="http://localhost:4319/#workbench" target="_blank" rel="noreferrer">Open in a separate tab ↗</a></p>
          <iframe title="Mac workbench" src="http://localhost:4319/dashboard-studio#workbench" allow="microphone; loopback-network; local-network-access" referrerPolicy="origin" className="h-[76dvh] w-full border-0"/></>:
          <div className="tColumns"><section>{current?<><button className="tModel" aria-label="Enlarge model preview" disabled={!current.image} style={{backgroundImage:current.image?"url(data:image/webp;base64,"+current.image+")":"none"}} onClick={()=>enlarge("data:image/webp;base64,"+current.image)}>{!current.image?"Preview available on Mac":""}</button>
            <div className="tRow"><h2>{current.name}</h2><small>Version {current.version}</small></div></>:<p>No models ready for review.</p>}</section>
            <section><h2>Recent builds</h2>{reviews}</section></div>}
      </>}
    </div>
    {draft&&<Editor draft={draft} close={()=>open(undefined)} saving={saving} stale={!!draft.plant&&draft.version!==queue?.version}
      save={async cmd=>{const ok=await refresh(cmd);if(ok){select("Queue");location.hash="queue";inspect(cmd.id);}return ok;}}/>}
    {photo&&<button autoFocus className="tPreview" style={{backgroundImage:"url("+photo+")"}} aria-label="Close photo" onClick={()=>enlarge("")} onKeyDown={e=>{if(e.key==="Escape")enlarge("");}}>×</button>}
  </div>;
}
