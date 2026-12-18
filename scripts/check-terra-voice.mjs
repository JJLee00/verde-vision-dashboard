// Run with modern Node using built-in TypeScript stripping. No key or network.
import {EventEmitter} from "node:events";
import assert from "node:assert/strict";
import {converse,validTurn,estimate} from "../src/lib/terra-realtime.ts";

const turn={words:"",audio:"AQID",images:["data:image/jpeg;base64,AAAA"],context:"plant",silent:false,voice:"marin"};
const usage={input_tokens:200,output_tokens:50,input_token_details:{audio_tokens:10,image_tokens:20},output_token_details:{audio_tokens:30}};
assert(validTurn(turn));
assert(!validTurn({...turn,voice:"invalid"}));
assert(!validTurn({...turn,images:["https://example.org"]}));
assert(!validTurn({...turn,audio:"a".repeat(1920001)}));
assert.equal(estimate(usage,1),3700);
const ledger={used:1000000,limit:50000000,pending:1,notes:[{id:"a",note:"Keep natural variation"}],ok:true};
const tx=[],messages=[],packets=[];
const account=async(op,args)=>{tx.push({op,args});return ledger};
const signal=new AbortController().signal;
class FakeSocket extends EventEmitter{
 constructor(){super();queueMicrotask(()=>this.receive({type:"session.created"}))}
 receive(data){this.emit("message",JSON.stringify(data))}
 terminate(){this.emit("close")}
 send(text){
  const event=JSON.parse(text);
  messages.push(event);
  if(event.type==="session.update")queueMicrotask(()=>this.receive({type:"session.updated"}));
  if(event.type==="response.create")queueMicrotask(()=>{
   this.receive({type:"conversation.item.input_audio_transcription.completed",transcript:"Start next"});
   this.receive({type:"response.output_audio.delta",delta:"AAA="});
   this.receive({type:"response.output_audio_transcript.delta",delta:"Review this build"});
   this.receive({type:"response.done",response:{usage,status:"completed",output:[{type:"function_call",name:"propose",arguments:'{"action":"start","id":"test"}'}]}});
  })
 }
}
await converse(turn,"dummy",account,p=>packets.push(p),signal,()=>new FakeSocket());
assert.deepEqual(tx.map(t=>t.op),["reserve","settle"]);
assert.equal(tx[1].args.ticket,tx[0].args.ticket);
assert.equal(tx[1].args.micros,3501);
assert.deepEqual(messages.map(m=>m.type),["session.update","conversation.item.create","input_audio_buffer.append","input_audio_buffer.commit","response.create"]);
assert.match(JSON.stringify(messages[1]),/Keep natural variation/);
assert.equal(messages[1].item.content[1].type,"input_image");
assert.deepEqual(packets[2].action,{action:"start",id:"test"});
assert.equal(packets[2].transcript,"Start next");
assert(!JSON.stringify(packets).includes("dummy"));
await converse(turn,"unused",async()=>({...ledger,ok:false}),p=>assert(p.error),signal,()=>assert.fail());
const before=tx.length;
await assert.rejects(converse(turn,"unused",account,()=>{},signal,()=>{throw Error("connection failed")}));
assert.equal(tx[before+1].args.micros,0);
console.log("PASS simulated speech, transcription, vision, preference context, confirmation proposal, budget, failed handshake");
