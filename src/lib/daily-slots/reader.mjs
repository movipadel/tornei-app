// Server-only import: only the API route may import this module.
if(typeof window!=='undefined')throw Error('SERVER_ONLY');
import pg from 'pg';
import ca from './generated/ca.mjs';
import {posterPoolConfig} from './generated/poster/transport-config.mjs';
import {PosterTransport} from './generated/poster/pg-bindings.mjs';
import {appAvailability} from './generated/app-availability.mjs';
// Phase 07A authorized producer; epoch frozen to the verified database activation.
// No public/env flag can turn demo data into real provenance.
export const realAuthorization=Object.freeze({"enabled":true,"identityId":"daily-slots-producer","realReceivedFrom":"2026-11-29T10:17:18.071Z"});
export function createAvailabilityService(read,clock=Date.now){
 let pending=null;
 return async()=>{
  if(!pending){pending=(async()=>{try{return await read();}catch{return null;}})();}
  const p=pending;
  try{const source=await p;return source?appAvailability(source,clock(),realAuthorization):appAvailability(null,clock(),realAuthorization);}finally{if(pending===p)pending=null;}
 };
}
export const getAvailability=createAvailabilityService(async()=>{
 const password=process.env.DAILY_SLOTS_READER_DB_PASSWORD;
 if(!password)return null;
 const pool=new pg.Pool(posterPoolConfig('daily_slots_editorial_reader',password,ca));pool.on('error',()=>{});
 const transport=new PosterTransport(pool);
 try{return await transport.read();}finally{await transport.close();}
});
