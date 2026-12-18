"use client";
import { useEffect, useRef, useState } from "react";
import type { Command, Plant } from "./client";

type Photo = { src:string; value:string | number };
export type Draft = { name:string; prompt:string; plant?:Plant; version?:string };
async function resize(file:File) {
  if (!file.type.startsWith("image/") || file.type.includes("svg") || file.size > 25000000)
    throw Error("Choose a photo smaller than 25 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw Error("This browser can’t read that photo. Try JPEG, PNG or WebP."); }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    for(const [max,q] of [[1600,.88],[1440,.8],[1280,.72],[1024,.68],[800,.6]]) {
      const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      ctx.fillStyle="#fff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const src=canvas.toDataURL("image/jpeg",q);
      if(src.startsWith("data:image/jpeg;base64,") && src.length<=480000) return {src,value:src};
    }
    throw Error("Photo is too detailed. Crop it and try again.");
  } finally { URL.revokeObjectURL(url); }
}

export function Editor({draft,close,save,saving,stale}:{draft:Draft;close:()=>void;save:(cmd:Command)=>Promise<boolean>;saving:boolean;stale:boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name,rename]=useState(draft.name);
  const [brief,write]=useState(draft.prompt);
  const [front,prioritize]=useState(false);
  const [photos,setPhotos]=useState<Photo[]>(()=>draft.plant?.photos?.map((p,i)=>({src:"data:image/webp;base64,"+p,value:i}))??[]);
  const [error,report]=useState("");
  const [reading,read]=useState(false);
  const [preview,view]=useState("");
  const last=useRef({text:"",id:""});
  const pending=useRef(false);
  useEffect(()=>{ const d=dialog.current!; d.showModal(); return ()=>d.close(); },[]);
  async function add(files:FileList) {
    if(pending.current || saving || !files.length) return;
    if(files.length+photos.length>5) return report("Use up to five photos. Remove one before adding more.");
    pending.current=true;read(true);report("");
    try {
      const next=[...photos];
      for(const file of Array.from(files)) next.push(await resize(file));
      setPhotos(next);
    } catch(e) { report(e instanceof Error?e.message:"Unable to load image."); }
    finally { pending.current=false; read(false); }
  }
  return <dialog className="tDialog" aria-labelledby="draft-title" ref={dialog} onCancel={e=>{e.preventDefault();if(preview)view("");else if(!saving)close();}}>
    <form onSubmit={async e=>{
      e.preventDefault();
      if(!name.trim()||reading||saving||stale)return;
      const data={name:name.trim(),brief,front,photos:photos.map(p=>p.value),target:draft.plant?.id,version:draft.version};
      const text=JSON.stringify(data);
      if(last.current.text!==text)last.current={text,id:crypto.randomUUID()};
      report("");
      if(await save({...data,id:last.current.id,op:draft.plant?"edit":"draft"}))close();
      else report("Could not confirm this change. Check the queue or retry.");
    }}>
      <div className="tRow"><h2 id="draft-title">{draft.plant?"Edit plant":"New plant"}</h2>
        <button type="button" aria-label="Close" disabled={saving} onClick={close} className="tClose">×</button></div>
      <fieldset disabled={saving||reading}>
        <label>Plant name<input autoFocus required maxLength={120} value={name} onChange={e=>rename(e.target.value)} placeholder="e.g. Desert willow" /></label>
        <div className="tRow"><strong>Reference images</strong><small>{photos.length} / 5</small></div>
        {photos.length>0&&<div className="tImages">{photos.map((p,i)=><div key={i}>
          <button type="button" aria-label={"View photo "+(i+1)} onClick={()=>view(p.src)} style={{backgroundImage:'url("'+p.src+'")'}}/>
          <button type="button" aria-label={"Remove photo "+(i+1)} onClick={()=>setPhotos(photos.filter((_,j)=>j!==i))}>×</button>
        </div>)}</div>}
        <label className="tDrop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void add(e.dataTransfer.files);}}>
          <input type="file" aria-label="Add reference images" accept="image/*" multiple onChange={e=>{if(e.target.files)void add(e.target.files);e.target.value="";}}/>
          {reading?"Preparing photos…":"＋ Choose photos or drop them here"}
        </label>
        <label>Prompt<textarea maxLength={4000} rows={4} value={brief} onChange={e=>write(e.target.value)} placeholder="Describe the shape, size, foliage and details to match…" /></label>
        <label>Queue position<select value={front?"front":"normal"} onChange={e=>prioritize(e.target.value==="front")}>
          <option value="normal">{draft.plant?"Keep position":"End of queue"}</option><option value="front">Next to build</option>
        </select></label>
      </fieldset>
      {(error||stale)&&<p role="alert">{stale?"The queue changed. Reopen the current plant before saving.":error}</p>}
      <div className="tRow"><small>Builds start only when confirmed.</small>
        <button className="tPrimary" disabled={!name.trim()||saving||reading||stale}>{saving?"Saving…":draft.plant?"Save changes":"Add to queue"}</button></div>
    </form>
    {preview&&<button className="tPreview" aria-label="Close image" style={{backgroundImage:'url("'+preview+'")'}} onClick={()=>view("")}>×</button>}
  </dialog>;
}
