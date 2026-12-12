// node scripts/bake-stone.mjs ../vision-astra
// Bake physical material channels and small catalog renders offline, never at runtime.
import sharp from 'sharp';
import fs from 'node:fs';
const root = process.argv[2], assets = root+'/Test/Test/Assets.xcassets', out='public/materials';
fs.mkdirSync(out,{recursive:true});
const n=1024, clamp=x=>Math.min(255,Math.max(0,Math.round(x)));
async function save(name,buf) {
  const dir=assets+'/'+name+'.imageset';
  fs.mkdirSync(dir,{recursive:true});
  const filename=name+'.png';
  fs.writeFileSync(dir+'/Contents.json',JSON.stringify({images:[{filename,idiom:'universal',scale:'1x'}],info:{author:'xcode',version:1}},null,2)+'\n');
  fs.writeFileSync(dir+'/'+filename,buf);
}
const pixels=(data,width=n,height=n)=>sharp(data,{raw:{width,height,channels:3}});
async function thumb(id,texture){
  await save(id,await texture.clone().png().toBuffer());
  await texture.webp({quality:90}).toFile(out+'/'+id+'.webp');
}
for(const id of ['ivory','silver']){
 const rgb=await sharp(root+'/Tools/Stone/'+id+'.png').removeAlpha().resize(n,n).raw().toBuffer();
 const h=new Float32Array(n*n),normal=Buffer.alloc(n*n*3),rough=Buffer.alloc(n*n);
 for(let i=0;i<h.length;i++){
   const l=(rgb[i*3]+2*rgb[i*3+1]+rgb[i*3+2])/4;
   const pit=Math.max(0,(id==='ivory'?176:126)-l);
   h[i]=l*.0018-pit*.005;
   rough[i]=clamp(207-h[i]*82);
 }
 const at=(x,y)=>h[(y+n)%n*n+(x+n)%n];
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const a=at(x-1,y)-at(x+1,y), b=at(x,y+1)-at(x,y-1), k=127/Math.hypot(a,b,1);
   normal.set([clamp(128+k*a),clamp(128+k*b),clamp(128+k)],(y*n+x)*3);
 }
 await save(id+'_albedo',await pixels(rgb).png().toBuffer());
 await save(id+'_normal',await pixels(normal).png().toBuffer());
 await save(id+'_rough',await sharp(rough,{raw:{width:n,height:n,channels:1}}).toColourspace('b-w').png().toBuffer());
 await pixels(rgb).webp({quality:93}).toFile(out+'/'+id+'.webp');
 // 6 x 12 running bond, 3.66 m repeat like the legacy patio.
 const deck=Buffer.alloc(rgb.length);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const v=y*12/n,r=Math.floor(v),u=x*6/n+(r%2)/2,c=Math.floor(u)%6;
   const a=u%1,b=v%1,s=r*6+c,dist=Math.min(a,1-a,b/2,(1-b)/2)*.61;
   const src=((Math.floor(510*b/2+131*s)%n)*n+Math.floor(510*a+307*s)%n)*3;
   for(let k=0;k<3;k++)deck[(y*n+x)*3+k]=clamp(rgb[src+k]*(dist<.002?.58:dist<.005?.9:.96+.065*Math.sin(s*31)));
 }
 await save(id+'_deck',await pixels(deck).png().toBuffer());
 await pixels(deck).webp({quality:90}).toFile(out+'/'+id+'_deck.webp');
 // Orthographic cut sample, rolled edge with a blue mosaic below it.
 const w=320,t=204,render=Buffer.alloc(w*t*3);
 for(let y=0;y<t;y++)for(let x=0;x<w;x++){
   const v=y+x*.18-146, angle=Math.min(Math.PI/2,Math.max(0,v/14));
   const src=(Math.floor(500+v*(v<0?2.05:1.2))*n+Math.floor(x*1.35-v*.4+110))*3;
   const light=(.98*Math.cos(angle)+.72*Math.sin(angle))*(1+(normal[src]-128)/350);
   const joint=Math.abs(x-v*.27-240)<1.25;
   const tile=(x%32<2||v%29<2)?[152,162,153]:[38,104,122];
   for(let k=0;k<3;k++)render[(y*w+x)*3+k]=clamp(v>38?tile[k]*(.5+.46*Math.min(1,(v-38)/23)):rgb[src+k]*light*(joint?.62:1));
 }
 await thumb('coping_'+id,pixels(render,w,t));
}
for(const s of ['paver','sierra','travertine','flagstone','turf']){
 const key='hardscape_'+s+'_albedo';
 await thumb('surface_'+s,sharp(assets+'/'+key+'.imageset/'+key+'.png').resize(288,172));
}
for (const file of fs.readdirSync(assets).filter(x=>/^(tile|pebble)_.*\.imageset$/.test(x))) {
 const key=file.split('.')[0];
 await sharp(assets+'/'+file+'/'+key+'.png').webp({quality:90}).toFile(out+'/'+key+'.webp');
}
