// Bind each stream to a single port from the authenticated workbench frame.
// Never pass session cookies or provider credentials to the Mac.
export async function relayTerra(port:MessagePort,body:unknown,queue:boolean) {
  const abort=new AbortController();
  const stop=()=>abort.abort();
  window.addEventListener("pagehide",stop);
  port.onmessage=stop;
  try{
    const url=queue?"/api/terra/queue":"/api/terra/voice";
    const response=await fetch(url, {
      ...(queue&&!body?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),
      signal:AbortSignal.any([abort.signal,AbortSignal.timeout(57000)]),cache:"no-store"
    });
    if(!response.ok||!response.body)throw Error();
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer="";
    for(;;){
      const {value,done}=await reader.read();
      buffer+=value||"";
      const lines=buffer.split("\n");
      buffer=done?"":lines.pop()||"";
      for(const line of lines)if(line.trim())port.postMessage(JSON.parse(line));
      if(done)break;
    }
  }catch{
    port.postMessage({error:queue?"Queue changed or unavailable. Check it and retry.":"Terra could not connect. Please try again."});
  }finally{
    window.removeEventListener("pagehide",stop);
    port.postMessage({end:true});
    port.close();
  }
}
