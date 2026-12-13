// Run from the dashboard root with the vision checkout as argv[2].
// Offline material bake. Heights in texels, OpenGL tangent-space normals.
// The same two slabs feed the six tints, the deck and the sample cards.
const sharp=require("sharp"),fs=require("fs"),path=require("path");
const {colors}=require("jiti").createJiti(__filename)("../../src/lib/pool/stone.ts");
const root=process.argv[2]||"../vision-astra", assets=path.join(root,"Test/Test/Assets.xcassets");
const N=1024,L=N*N,idx=(x,y)=>(x&1023)+((y&1023)<<10);
const unit=x=>Math.max(0,Math.min(1,x)),byte=x=>Math.round(255*unit(x/255));
const smooth=x=>unit(x)**2*(3-2*unit(x));
const raw=(data,width=N,height=N,channels=3)=>sharp(data,{raw:{width,height,channels}});
async function save(key,img,web){
 const dir=path.join(assets,key+".imageset");
 fs.mkdirSync(dir,{recursive:true});
 const desc=path.join(dir,"Contents.json");
 if(!fs.existsSync(desc))fs.writeFileSync(desc,JSON.stringify({images:[{filename:key+".png",idiom:"universal",scale:"1x"}],info:{version:1,author:"xcode"}}));
 await img.clone().png().toFile(path.join(dir,key+".png"));
 if(web)await img.webp({quality:91}).toFile("public/materials/"+web+".webp");
}
// Periodic, separable box filter. Do not introduce height discontinuities at UV wraps.
function blur(a,r){
 const b=new Float32Array(L),c=new Float32Array(L),d=2*r+1;
 for(let y=0;y<N;y++){
  let sum=0;
  for(let x=-r;x<=r;x++)sum+=a[idx(x,y)];
  for(let x=0;x<N;x++){
   b[idx(x,y)]=sum/d;sum+=a[idx(x+r+1,y)]-a[idx(x-r,y)];
  }
 }
 for(let x=0;x<N;x++){
  let sum=0;
  for(let y=-r;y<=r;y++)sum+=b[idx(x,y)];
  for(let y=0;y<N;y++){
   c[idx(x,y)]=sum/d;sum+=b[idx(x,y+r+1)]-b[idx(x,y-r)];
  }
 }
 return c;
}
function normal(h,weight){
 const data=Buffer.alloc(L*3),angles=new Uint32Array(901);
 for(let i=0;i<L;i++){
  const x=i%N,y=i>>10;
  let dx=(h[idx(x-1,y)]-h[idx(x+1,y)])*weight*.5;
  let dy=(h[idx(x,y+1)]-h[idx(x,y-1)])*weight*.5;
  // Limit isolated steep gradients without losing low relief.
  const slope=Math.hypot(dx,dy);
  const scale=1/Math.sqrt(1+slope*slope/.88);
  dx*=scale;dy*=scale;
  const z=1/Math.hypot(1,dx,dy);
  angles[Math.round(Math.acos(z)*1800/Math.PI)]++;
  data[3*i]=byte(127.5*(1+dx*z));data[3*i+1]=byte(127.5*(1+dy*z));data[3*i+2]=byte(127.5*(1+z));
 }
 let n=0,p=0,mean=0;
 angles.forEach((a,k)=>{n+=a;mean+=a*k;if(n<L*.95)p=k});
 console.log('tilt mean / p95', (mean/(10*L)).toFixed(2),p/10);
 return data;
}
function light(n,i){
 return 1+((n[i*3]-127.5)*.41+(n[i*3+1]-127.5)*.54)/127.5+(n[i*3+2]-255)*.002;
}
async function bake(source){
 const warm=source==="ivory";
 let seed=warm?401:831;
 function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 // Overlap the source edges over a 64-texel band on both axes.
 const M=N+64,src=await sharp(path.join(root,'tools/Stone',source+'.png')).resize(M,M).removeAlpha().raw().toBuffer();
 const base=Buffer.alloc(L*3),luma=new Float32Array(L);
 for(let i=0;i<L;i++){
  const x=i%N,y=i>>10,fx=smooth(x/64),fy=smooth(y/64);
  for(let k=0;k<3;k++){
   const at=(a,b)=>src[3*(b*M+a)+k],row=b=>fx*at(x,b)+(1-fx)*at((x+N)%M,b);
   base[i*3+k]=byte(fy*row(y)+(1-fy)*row((y+N)%M));
  }
  luma[i]=.24*base[i*3]+.66*base[i*3+1]+.1*base[i*3+2];
 }
 const fine=blur(luma,1),mid=blur(fine,4),wide=blur(mid,13),cavity=new Float32Array(L);
 // Irregular clusters preferentially follow the darker, porous mineral bands.
 for(let j=0;j<5000;j++){
  const x=random()*N,y=random()*N,i=idx(x,y);
  if(random()>.26+(wide[i]-fine[i])*.035)continue;
  const span=1+random()**3*4.6;
  for(let l=0;l<4;l++){
   const cx=x+(random()-.5)*span*2.7,cy=y+(random()-.5)*span;
   const a=span*(.42+random()),b=a*(.24+random()*.55),s=(random()-.5)*(warm?1.3:.48);
   for(let u=Math.floor(-a);u<=a;u++)for(let v=Math.floor(-b);v<=b;v++){
    const q=idx(Math.floor(cx+u),Math.floor(cy+v+s*u));
    const depth=smooth((1-(u/a)**2-(v/b)**2)*1.55+(mid[q]-luma[q])*.011);
    cavity[q]=Math.max(cavity[q],depth);
   }
  }
 }
 const height=new Float32Array(L),rough=Buffer.alloc(L);
 for(let i=0;i<L;i++){
  const grain=luma[i]-fine[i],vein=fine[i]-wide[i],pit=Math.max(cavity[i],smooth((mid[i]-luma[i]-12)/64));
  cavity[i]=pit;
  height[i]=.010*grain+.022*vein+.009*(mid[i]-wide[i])-pit*1.08;
  rough[i]=byte(183+61*pit-.94*vein-.39*grain+15*(random()-.5));
 }
 const ao=blur(cavity,2),n=normal(height,warm?1.01:.81);
 const color=Buffer.alloc(3*L),lit=Buffer.alloc(3*L);
 for(let i=0;i<L;i++)for(let k=0;k<3;k++){
  const a=i*3+k;
  color[a]=byte((base[a]*(warm?.95:.99)+.16*(fine[i]-wide[i]))*(1-.18*cavity[i]-.14*ao[i]));
  lit[a]=byte(color[a]*light(n,i));
 }
 await save(source+'_albedo',raw(color));
 await save(source+'_normal',raw(n));
 await save(source+'_rough',raw(rough,N,N,1).toColourspace('b-w'));
 await raw(lit).webp({quality:92}).toFile('public/materials/'+source+'.webp');
 // Running bond, 6 by 12. Use the same height field for deck seams and grain.
 const deck=Buffer.alloc(3*L),dh=new Float32Array(L),dr=Buffer.alloc(L);
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const i=idx(x,y),r=(y+.5)*12/N,c=(x+.5)*6/N+(Math.floor(r)%2)*.5;
  const p=Math.floor(r)*6+Math.floor(c)%6;
  const u=c%1,v=r%1,dist=Math.min(u,1-u,v*.5,(1-v)*.5)*610;
  const q=idx(p*317+Math.floor(u*416),p*211+Math.floor(v*208));
  const edge=smooth((6-dist)/5),joint=1-smooth((dist-1)/2);
  dh[i]=height[q]*.42-.56*edge;
  dr[i]=byte(rough[q]+edge*24);
  for(let k=0;k<3;k++)deck[3*i+k]=byte(color[3*q+k]*(1+.057*Math.sin(71*p))*(1-.14*edge-.26*joint));
 }
 const dn=normal(dh,1.22);
 await save(source+'_deck',raw(deck));
 await save(source+'_deck_normal',raw(dn));
 await save(source+'_deck_rough',raw(dr,N,N,1).toColourspace('b-w'));
 for(let a=0;a<deck.length;a++)deck[a]=byte(deck[a]*light(dn,Math.floor(a/3)));
 await raw(deck).webp({quality:90}).toFile('public/materials/'+source+'_deck.webp');
 // Oblique sample of a coping lip over a tiled waterline. The stone uses
 // the very same lit texels as the desktop yard, including the stone tint.
 for(const c of colors.filter(c=>c.source===source)){
  const w=720,h=480,buf=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const d=y+x*.21-402,cut=x-y*.28-417;
   const face=Math.max(0,d),q=idx((x-y*.28)*.82+85+(cut>0?317:0),Math.min(d,0)*.98+face*.79+628);
   const joint=1-smooth((Math.abs(cut)-1.7)/4);
   let shade=(1-.53*joint)*(1+.12*Math.exp(-((d+4)**2)/24)-.34*smooth(d/9));
   for(let k=0;k<3;k++){
    let val=lit[q*3+k]*shade*c.tint[k];
    if(d>45){
     const tile=Math.abs(cut%93)<2 || (d-45)%59<2;
     val=(tile?[111,130,129]:[32,86,103])[k]*(.45+.5*smooth((d-45)/64))*(1+.05*Math.sin(Math.floor(cut/93)*47));
    }
    buf[(y*w+x)*3+k]=byte(val);
   }
  }
  await save('coping_'+c.name,raw(buf,w,h).resize(240,160),'coping_'+c.name);
 }
}
// Contact sheet built from the actual picker images.
async function samples(){
 const layers=[];
 for(let i=0;i<colors.length;i++){
  const c=colors[i],x=20+(i%3)*256,y=20+Math.floor(i/3)*208;
  layers.push({input:path.join(assets,'coping_'+c.name+'.imageset','coping_'+c.name+'.png'),left:x,top:y});
  const title=c.name[0].toUpperCase()+c.name.slice(1);
  layers.push({input:Buffer.from(`<svg width="240" height="36" xmlns="http://www.w3.org/2000/svg"><text x="0" y="24" font-family="Helvetica" font-size="17" font-weight="bold" fill="#213d34">${title}</text></svg>`),left:x,top:y+160});
 }
 await sharp({create:{width:792,height:430,channels:3,background:'#f6f3ea'}}).composite(layers).png().toFile(path.join(__dirname,'Travertine.png'));
}

(async()=>{for(const s of ['ivory','silver']){console.log(s);await bake(s)}await samples()})().catch(e=>{console.error(e);process.exitCode=1});
