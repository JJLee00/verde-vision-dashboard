const ts=require("typescript");
module.exports=function(src){
 const code=src.replaceAll(/url\(\/materials\/(.*?)\.webp\)/g,'url(\u0024{window.samples[`$1`]})')
 .replace('image.src="/materials/"+map.key+".webp"','image.src=window.samples[map.key]')
 .replace('url(\u0024{window.samples[`\x27+deck+\x27_deck`]})','url(\x27+window.samples[deck+"_deck"]+\x27)');
 return ts.transpileModule(code,{fileName:this.resourcePath,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;
}
