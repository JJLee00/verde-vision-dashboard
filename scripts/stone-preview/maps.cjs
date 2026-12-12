// Bake sample cards and mipmap-ready yard textures from the headset assets.
const sharp=require('sharp'), fs=require('fs'),path=require('path');
const {colors,paving}=require("jiti").createJiti(__filename)("../../src/lib/pool/stone.ts");
const root=process.argv[2]||'../vision-astra/Test/Test/Assets.xcassets';
const png=key=>path.join(root,key+'.imageset',key+'.png');
async function sample(key,img){
 const dir=path.dirname(png(key));
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'Contents.json'),JSON.stringify({images:[{filename:key+'.png',idiom:'universal',scale:'1x'}],info:{version:1,author:'xcode'}}));
 await img.resize(240,160).png().toFile(png(key));
 await sharp(png(key)).webp({quality:92}).toFile('public/materials/'+key+'.webp');
}
// The two unit-paver assets are 4x4 atlases. Lay them before downsampling.
async function lay(img,holland){
 const {data,info}=await img.raw().toBuffer({resolveWithObject:true});
 const out=Buffer.alloc(1024*1024*3);
 // Holland running bond and Sierra 9/6 inch modular, per HardscapePaverUnits.
 for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){
  let a,b,u,v,w,h;
  if(holland){
   w=256;h=128;b=Math.floor(y/h);
   const sx=(x+(b%2)*128)%1024;
   a=Math.floor(sx/w);u=sx%w;v=y%h;
  }else{
   const mx=x>>8,my=y>>8,sx=x%256,sy=y%256;
   const splitX=(mx+my)%2?102:154,splitY=my%2?102:154;
   a=mx*2+Number(sx>=splitX);b=my*2+Number(sy>=splitY);
   u=sx<splitX?sx:sx-splitX;v=sy<splitY?sy:sy-splitY;
   w=sx<splitX?splitX:256-splitX;h=sy<splitY?splitY:256-splitY;
  }
  const cell=(a*13+b*7+a*b*3+5)%16;
  const i=(Math.floor((Math.floor(cell/4)+v/h)*info.height/4)*info.width+Math.floor((cell%4+u/w)*info.width/4))*info.channels;
  const edge=Math.min(u,v,w-1-u,h-1-v);
  const gain=edge<2?.51:edge<5?(v<5||u<5?1.13:.78):1;
  for(let k=0;k<3;k++)out[(y*1024+x)*3+k]=Math.min(255,Math.round(data[i+k]*gain));
 }
 return sharp(out,{raw:{width:1024,height:1024,channels:3}});
}

(async()=>{
 for(const c of colors){
  if(c.name===c.source)continue;
  // Tint only the stone. Keep water and tile constant for comparison.
  const {data,info}=await sharp(png('coping_'+c.source)).removeAlpha().raw().toBuffer({resolveWithObject:true});
  for(let i=0;i<data.length;i+=3){
   const weight=Math.max(0,Math.min(1,(data[i]-data[i+2]+20)/20));
   for(let k=0;k<3;k++)data[i+k]=Math.round(data[i+k]*(1+weight*(c.tint[k]-1)));
  }
  await sample('coping_'+c.name,sharp(data,{raw:info}));
 }
 for(const p of paving){
  let img=sharp(png('hardscape_'+p.key+'_albedo')).removeAlpha();
  if(p.key==='sierra'||p.key==='paver')img=await lay(img,p.key==='paver');
  await img.clone().resize(1024,1024).webp({quality:86}).toFile('public/materials/yard_'+p.key+'.webp');
  if(['dg','concrete'].includes(p.key))continue;
  const {width}=await img.metadata();
  const w=Math.floor(width*(p.size>2?.52:.92)),h=Math.floor(w*2/3);
  await sample('surface_'+p.key,img.extract({left:Math.floor((width-w)/2),top:Math.floor((width-h)/2),width:w,height:h}));
 }
})().catch(e=>{console.error(e);process.exitCode=1});
