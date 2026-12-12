const {webpack}=require('next/dist/compiled/webpack/webpack');
const fs=require('fs'),path=require('path');
const tmp=fs.mkdtempSync('/tmp/vv-preview-');
webpack({mode:'production',devtool:false,entry:__dirname+'/index.jsx',optimization:{minimize:false},resolve:{extensions:['.js','.ts','.tsx','.jsx','.json'],alias:{'@':path.resolve('src')}},module:{rules:[{test:/\.(tsx?|jsx)$/,use:__dirname+'/loader.cjs'}]},output:{path:tmp,filename:'demo.js'}},async(err,stats)=>{
 if(err||stats.hasErrors()){console.error(err??stats.toString({all:false,errors:true}));process.exitCode=1;return}
 const css=await require('postcss')([require('@tailwindcss/postcss')()]).process(fs.readFileSync('src/app/globals.css','utf8'),{from:path.resolve('src/app/globals.css')});
 const samples=Object.fromEntries(fs.readdirSync('public/materials').map(file=>[file.split('.')[0],'data:image/webp;base64,'+fs.readFileSync('public/materials/'+file).toString('base64')]));
 const js=fs.readFileSync(tmp+'/demo.js','utf8').replaceAll(/<\/script/ig,'<\\/script');
 fs.writeFileSync('../Pool-Studio-Astra.html','<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verde Vision · Pool studio</title><style>'+css.css+':root{--font-newsreader:Georgia;--font-schibsted:system-ui}button{cursor:pointer}body{min-width:860px}</style><div id="root"></div><script>window.samples='+JSON.stringify(samples)+';'+js+'</script>');
 fs.rmSync(tmp,{recursive:true});
});
