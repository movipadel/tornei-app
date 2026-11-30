// Server-only, fixed service origin. No credentials ever returned to the browser.
if(typeof window!=='undefined')throw Error('SERVER_ONLY');
const paths={admin:'/admin-control',poster:'/admin-poster',availability:'/availability'};
/** @param {string} kind @param {{method?:string,body?:string}} options */
export async function dailySlotsBridge(kind,{method='GET',body}={},env=process.env,request=fetch){
 const path=paths[kind],key=env.DAILY_SLOTS_ADMIN_BRIDGE_KEY;
 if(env.DAILY_SLOTS_ADMIN_ENABLED!=='REVIEWED_ADMIN'||!path||!key||!/^[A-Za-z0-9_-]{43,128}$/.test(key))return new Response(null,{status:503});
 if(method!=='GET'&&!(method==='PUT'&&kind==='admin'))return new Response(null,{status:405});
 try{const r=await request('https://movi-daily-slots-probe.vercel.app'+path,{method,body,headers:{authorization:'Bearer '+key,...(body?{'content-type':'application/json'}:{})},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(kind==='poster'?8000:3000)});
  if(!r.ok)return Response.json({error:r.status===409?'CONFIG_CONFLICT':'DAILY_SLOTS_UNAVAILABLE'},{status:r.status===409?409:503});
  const mime=kind==='poster'?'image/jpeg':'application/json';if(r.headers.get('content-type')?.split(';')[0]!==mime)return new Response(null,{status:503});
  const limit=kind==='poster'?2097152:262144;let length=0;const chunks=[];if(!r.body)return new Response(null,{status:503});for await(const chunk of r.body){length+=chunk.length;if(length>limit)return new Response(null,{status:503});chunks.push(chunk);}
  return new Response(Buffer.concat(chunks),{headers:{'content-type':mime,'cache-control':'no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'}});
 }catch{return new Response(null,{status:503});}
}
