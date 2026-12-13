import {useState,useRef,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {PoolPanel} from '@/app/dashboard/projects/[id]/site-plan/pool-panel';
import {DeskPool,PoolPatterns} from '@/app/dashboard/projects/[id]/site-plan/pool-art';
import {PoolCut} from '@/app/dashboard/projects/[id]/site-plan/pool-cut';
import {placed} from '@/lib/pool/shapes';
import {changed,addFeature,slidDrop} from '@/lib/pool/edit';
import {stoneFor,stones,paving,pavingFor} from "@/lib/pool/stone";
import {stoneOf,newFinish} from '@/lib/pool/design';
import {basinOf} from '@/lib/pool/basin';
import {createGLLayer} from '@/lib/viewer/gl/layer';

const initial={pool:{...placed("rectangle",[0,0],0),reached:null,finish:{...newFinish(),copingID:"ivory",materialVersion:1}},deck:"ivory"};
const feet=([x,z])=>[x/.3048,z/.3048];
function PoolView({pool,deck,zoom,onFail,dry}){
 const canvas=useRef();
 useEffect(()=>{
   const cv=canvas.current;
   let gl;
   try {gl=createGLLayer(cv)} catch(e){console.error(e)}
   const b=basinOf(pool,dry);
   if(!gl || !b){onFail();return}
   const basin={...b,pos:b.pos.map(n=>n/.3048),holes:b.holes.map(r=>r.map(feet)),rooms:b.rooms.map(r=>r.map(feet)),lines:b.lines.map(l=>({...l,pts:l.pts.map(feet),y:l.y/.3048}))};
   const pts=[[-60,-60],[60,-60],[60,60],[-60,60]];
   const yard={ground:{pts,x0:-60,x1:60,z0:-60,z1:60},boundary:[],features:[],removals:[],hardscape:[{style:pavingFor(deck)?.style??'Travertine',stoneID:stoneFor(deck)?.id,pts}],pools:[{stone:[],water:[],ledges:[],spas:[],basin}]};
   let rev=-1,frame;
   function draw(){
     const W=cv.clientWidth,H=cv.clientHeight;
     if(W&&H&&rev!==gl.materialRevision){
       gl.resize(W,H,Math.min(2,devicePixelRatio));
       const dist=zoom?9:44,sy=.8,cz=.6;
       const view={eye:[0,dist*sy,dist*cz+(zoom?8:0)],fw:[0,-sy,-cz],up:[0,cz,-sy],rt:[1,0,0],W,H,focal:Math.min(.99*W,1.35*H)};
       if(!gl.draw(view,yard,[],1)){onFail();return}
       rev=gl.materialRevision;
     }
     frame=requestAnimationFrame(draw);
   }
   const resize=new ResizeObserver(()=>{rev=-1});resize.observe(cv);draw();
   return ()=>{resize.disconnect();cancelAnimationFrame(frame);gl.dispose()};
 },[pool,deck,zoom,onFail,dry]);
 return <canvas ref={canvas} className="absolute inset-0 h-full w-full"/>;
}
function Pilot(){
 const [history,setHistory]=useState([initial]), [index,go]=useState(0);
 const {pool,deck}=history[index], [tab,setTab]=useState(4),[feature,pick]=useState(null),[arm,hold]=useState(null);
 const [mode,view]=useState('3D'),[notice,say]=useState(''),[done,close]=useState(false);
 const stone=stoneOf(pool);
 function apply(next){setHistory([...history.slice(0,index+1),next]);go(index+1);say('')}
 function edit(fn){
  const r=fn(pool);
  const e='refused' in r?r:changed(pool,()=>r.pool??r);
  if(e.refused){say(e.refused);return false}
  apply({pool:e.pool,deck});return true;
 }
 function onArm(a){
  if(a?.shape){const r=addFeature(pool,a.kind,a.shape);if(edit(()=>r)){pick(r.id);hold(null)}}else hold(a)
 }
 const [fail]=useState(()=>()=>{view("Plan");say("3D requires WebGL 2. Showing the plan.")});
 const ppm=700/Math.max(12,...pool.vertices.map(v=>Math.max(Math.abs(v.positionX)*2.6,Math.abs(v.positionZ)*3.6)));
 return <div className="flex h-screen flex-col bg-card text-ink">
 <header className="flex items-center gap-6 border-b border-rule px-6 py-4"><b className="tracking-widest text-accent">VERDE VISION</b><span className="font-serif text-2xl">Pool studio</span><span className="ml-auto text-xs text-muted">Astra · Local preview · Changes stay in this window</span></header>
 <div className="flex min-h-0 flex-1">
 <main className="relative flex min-w-0 flex-1 flex-col bg-paper">
 <div className="relative min-h-0 flex-1">
 {mode==="Plan"?<svg viewBox="0 0 740 530" className="h-full w-full"><PoolPatterns/><DeskPool pool={pool} S={([x,z])=>[370+x*ppm,265+z*ppm]} ppm={ppm} look={done?"water":"dry"}/></svg>:<PoolView dry={!done} pool={pool} deck={deck} zoom={mode==="Detail"} onFail={fail}/>}
 <nav className="absolute left-5 top-5 flex gap-1 rounded-full bg-card p-1 shadow-md">{['Plan','3D','Detail'].map(m=><button key={m} className={'rounded-full px-5 py-2 text-sm '+(mode===m?'bg-accent text-white':'')} onClick={()=>view(m)}>{m}</button>)}</nav>
 {notice && <p className="absolute bottom-4 left-5 rounded-lg bg-card p-3 text-sm">{notice}</p>}
 </div>
 {tab===2 && !done && <div className="h-60"><PoolCut pool={pool} big finish picked={null} onSlide={(end,t)=>edit(p=>slidDrop(p,end,t))}/></div>}
 <footer className="flex flex-wrap items-center gap-4 border-t border-rule bg-card px-5 py-4 text-sm">
 <span className="h-12 w-20 rounded-lg bg-cover" style={{backgroundImage:`url(/materials/${stoneFor(deck)?"coping_"+stoneFor(deck).name:"surface_"+deck}.webp)`}}/>
 <label>Patio <select className="rounded-lg border border-rule bg-card p-2" value={deck} onChange={e=>apply({pool,deck:e.target.value})}>
 <optgroup label="Surfaces">{paving.slice(0,5).map(p=><option key={p.key} value={p.key}>{p.style}</option>)}</optgroup>
 <optgroup label="Travertine">{stones.filter(s=>s.id===s.name).map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</optgroup>
 </select></label>
 <button className="rounded-lg border border-rule-strong px-3 py-2 disabled:opacity-50" disabled={!stone || deck===stone} onClick={()=>apply({pool,deck:stone})}>{stone===deck?'Matched to coping':'Match pool coping'}</button>
 {done && <button className="ml-auto rounded-lg bg-accent px-4 py-3 text-white" onClick={()=>close(false)}>Edit pool</button>}
 </footer></main>
 {!done && <aside className="flex w-[360px] flex-col border-l border-rule bg-card">
 <PoolPanel pool={pool} name="Rio Verde" tab={tab} onTab={t=>{setTab(t);hold(null);pick(null);view(t===4?'3D':'Plan')}} edit={edit} canUndo={index>0} canRedo={index<history.length-1} onUndo={()=>go(index-1)} onRedo={()=>go(index+1)} onClose={()=>close(true)} onDone={()=>{view('3D');close(true)}} feature={feature} onFeature={pick} arm={arm} onArm={onArm} prices={{}}/>
 </aside>}
 </div></div>;
}
createRoot(document.getElementById("root")).render(<Pilot/>);
