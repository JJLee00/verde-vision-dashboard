import { canUseTerra } from "@/lib/terra-admin";
import { createClient } from "@/lib/supabase/server";
import { converse, validTurn, type Account } from "@/lib/terra-realtime";

export const maxDuration = 60;
const headers={"Cache-Control":"private, no-store","Content-Type":"application/x-ndjson"};
export async function POST(request:Request) {
  const fail=(status:number)=>new Response(null,{status,headers});
  if(request.headers.get("origin")!==new URL(request.url).protocol+"//"+request.headers.get("host")||
    request.headers.get("content-type")!=="application/json"||!(await canUseTerra()))return fail(403);
  if(Number(request.headers.get("content-length"))>4400000)return fail(413);
  const body=await request.json().catch(()=>null);
  if(!body)return fail(400);
  const key=process.env.TERRA_OPENAI_API_KEY?.trim();
  if(!key)return Response.json({enabled:false},{headers});
  const client=await createClient();
  const account:Account=async(op,args)=>{
    const {data,error}=await client.rpc("terra_voice",{op,args});
    if(error||!data)throw Error("Terra could not verify usage or memory. Please try again.");
    return data;
  };
  if(body.op==="status"||body.op==="remember"||body.op==="forget"){
    const args=body.op==="remember"?{note:String(body.note||"").trim().slice(0,300)}:
      body.op==="forget"?{id:body.id}:{};
    try{return Response.json({enabled:true,ledger:await account(body.op,args)},{headers});}
    catch{return fail(503);}
  }
  if(body.op!=="turn"||!validTurn(body))return fail(400);
  const controller=new AbortController(),encoder=new TextEncoder();
  const signal=AbortSignal.any([request.signal,controller.signal]);
  return new Response(new ReadableStream({
    start(stream){
      function send(data:Record<string,unknown>){
        if(!signal.aborted)stream.enqueue(encoder.encode(JSON.stringify(data)+"\n"));
      }
      void converse(body,key,account,send,signal)
        .catch(e=>send({error:e instanceof Error && /^(Terra|OpenAI|Voice|No reply)/.test(e.message)?e.message:"Voice unavailable."}))
        .finally(()=>{if(!controller.signal.aborted)stream.close();});
    },
    cancel(){controller.abort();}
  }),{headers});
}
