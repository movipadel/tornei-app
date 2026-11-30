export const venueOrder = ['saluzzo','manta','costigliole','centallo','revello'] as const;
const names = ['Saluzzo','Manta','Costigliole','Centallo','Revello'];
export type Availability = {state:'available'|'empty'|'unavailable'; date:string|null; acquiredAt:string|null; venues:{id:string;name:string;slots:string[]}[]; total:number; venueCount:number};
export const unavailable = ():Availability => ({state:'unavailable',date:null,acquiredAt:null,venues:[],total:0,venueCount:0});
export function showAvailabilityCard(data:Availability,loading:boolean){return !loading&&data.state==='available'&&data.total>0&&data.venueCount>0;}
export function romeClock(now:number){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const v=(k:string)=>p.find(x=>x.type===k)!.value;
 return {date:`${v('year')}-${v('month')}-${v('day')}`,time:`${v('hour')}:${v('minute')}:${v('second')}`};
}
// Receives only the server-authorized public projection, never receipts or V1 payloads.
export function currentAvailability(input:unknown,now:number):Availability {
 if(!input||typeof input!=='object')return unavailable();
 const x=input as Availability & {policy?:string},clock=romeClock(now);
 const configured=x.policy==='configured-v1';
 if(!['available','empty'].includes(x.state)||x.date!==clock.date||typeof x.acquiredAt!=='string'||!Number.isFinite(Date.parse(x.acquiredAt))||Date.parse(x.acquiredAt)>now||now-Date.parse(x.acquiredAt)>86400000||romeClock(Date.parse(x.acquiredAt)).date!==clock.date||!Array.isArray(x.venues))return unavailable();
 const md=clock.date.slice(5),winter=md>='10-15'||md<='04-15';
 const seen=new Set<string>();
 for(const v of x.venues){if(!v||!venueOrder.includes(v.id as typeof venueOrder[number])||seen.has(v.id)||!Array.isArray(v.slots)||v.slots.some(t=>typeof t!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))return unavailable();seen.add(v.id);}
 const venues=venueOrder.flatMap((id,i)=>{
  if(id==='revello'&&winter&&!configured)return [];
  const raw=x.venues.find(v=>v.id===id);if(!raw)return [];
  const all=[...new Set(raw.slots)];if(!configured&&all.length>(id==='revello'?4:8))return [{id,name:names[i],slots:['INVALID']}];
  const slots=all.filter(t=>t+':00'>clock.time).sort();return slots.length?[{id,name:names[i],slots}]:[];
 });
 if(venues.some(v=>v.slots.includes('INVALID')))return unavailable();
 const total=venues.reduce((n,v)=>n+v.slots.length,0);
 return {state:total?'available':'empty',date:clock.date,acquiredAt:x.acquiredAt,venues,total,venueCount:venues.length};
}
