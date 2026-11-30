// Candidate dynamic flow. Not imported by the operational receiver/renderer.
export const venues=['saluzzo','manta','costigliole','centallo','revello'] as const;
export const names=['Saluzzo','Manta','Costigliole','Centallo','Revello'];
export const days=['Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato','Domenica'];
export type Court={id:string;name:string;venue:typeof venues[number];indoor:boolean;verified:boolean;wansportName?:string;wansportId?:null};
export type Day={enabled:boolean;first:string;last:string};
export type Settings={revision:number;timezone:'Europe/Rome';duration:90;acquisitionTime:'08:00';courtIds:string[];week:Day[];channels:{app:boolean;facebook:boolean;instagram:boolean}};
export function sameSettings(a:Settings,b:Settings){
 const comparable=(s:Settings)=>JSON.stringify([s.timezone,s.duration,s.acquisitionTime,[...s.courtIds].sort(),s.week.map(d=>[d.enabled,d.first,d.last]),s.channels.app,s.channels.facebook,s.channels.instagram]);
 return comparable(a)===comparable(b);
}
const time=(x:unknown):x is string=>typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x);
export function validateSettings(value:unknown,courts:Court[],operational=true):Settings{
 const s=value as Settings;
 if(!s||!Number.isSafeInteger(s.revision)||s.revision<1||s.timezone!=='Europe/Rome'||s.duration!==90||s.acquisitionTime!=='08:00'||!Array.isArray(s.week)||s.week.length!==7||!Array.isArray(s.courtIds)||new Set(s.courtIds).size!==s.courtIds.length)throw Error('INVALID_SETTINGS');
 if(courts.some(c=>!c.id||!venues.includes(c.venue))||new Set(courts.map(c=>c.id)).size!==courts.length)throw Error('INVALID_INVENTORY');
 if(s.courtIds.some(id=>!courts.some(c=>c.id===id&&(!operational||c.verified))))throw Error('UNVERIFIED_COURT');
 if(s.week.some(d=>typeof d.enabled!=='boolean'||!time(d.first)||!time(d.last)||d.first>d.last))throw Error('INVALID_WINDOW');
 if(!s.channels||Object.keys(s.channels).sort().join(',')!=='app,facebook,instagram'||Object.values(s.channels).some(v=>typeof v!=='boolean'))throw Error('INVALID_CHANNELS');
 return structuredClone(s);
}
export function initialSettings(courts:Court[]):Settings{return {revision:1,timezone:'Europe/Rome',duration:90,acquisitionTime:'08:00',courtIds:courts.filter(c=>c.indoor).map(c=>c.id),week:days.map((_,i)=>({enabled:i<5,first:'17:00',last:'23:59'})),channels:{app:true,facebook:true,instagram:true}};}
export function preset(s:Settings,courts:Court[],mode:'winter'|'summer'){return {...s,courtIds:courts.filter(c=>mode==='summer'||c.indoor).map(c=>c.id)};}
export function replicate(s:Settings,from:number,targets:number[]):Settings{
 if(!s.week[from]||targets.some(i=>!Number.isInteger(i)||i<0||i>6))throw Error('INVALID_DAY');
 return {...s,week:s.week.map((d,i)=>targets.includes(i)?{...d,first:s.week[from].first,last:s.week[from].last}:{...d})};
}
export function localClock(now:number){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(v=>[v.type,v.value]));return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}:${p.second}`};}
export type Cycle={id:string;date:string;settings:Settings;courts:Court[];purpose:'REAL'|'DEMO';enabled:boolean};
// Captured server-side before acquisition. Later configuration changes affect next cycle only.
export function startCycle(id:string,value:unknown,courts:Court[],now:number,purpose:'REAL'|'DEMO'='REAL'):Cycle{
 const settings=validateSettings(value,courts,purpose==='REAL'),date=localClock(now).date;
 const index=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
 return {id,date,settings,courts:structuredClone(courts),purpose,enabled:settings.week[index].enabled&&settings.courtIds.length>0};
}
export type DynamicPayload={schema_version:'1.1';cycle_id:string;configuration_revision:number;date:string;timezone:'Europe/Rome';acquired_at:string;duration_minutes:90;status:'SUCCESS'|'PARTIAL';courts:{id:string;status:'OK'|'ERROR';slots:string[]}[]};
export function validateDynamic(value:unknown,cycle:Cycle,receivedAt:number):DynamicPayload{
 const p=value as DynamicPayload;
 if(!cycle.enabled||!p||p.schema_version!=='1.1'||p.cycle_id!==cycle.id||p.configuration_revision!==cycle.settings.revision||p.date!==cycle.date||p.timezone!=='Europe/Rome'||p.duration_minutes!==90||!['SUCCESS','PARTIAL'].includes(p.status))throw Error('INVALID_CYCLE_PAYLOAD');
 const acquired=Date.parse(p.acquired_at);
 if(!Number.isFinite(acquired)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?\+0[12]:00$/.test(p.acquired_at)||localClock(acquired).date!==p.date||localClock(acquired).time!==p.acquired_at.slice(11,19)||localClock(receivedAt).date!==p.date||receivedAt-acquired>900000||acquired-receivedAt>60000)throw Error('INVALID_FRESHNESS');
 if(!Array.isArray(p.courts)||p.courts.length!==cycle.settings.courtIds.length||new Set(p.courts.map(c=>c.id)).size!==p.courts.length||p.courts.some(c=>!cycle.settings.courtIds.includes(c.id)))throw Error('COURT_MISMATCH');
 const window=cycle.settings.week[(new Date(p.date+'T12:00:00Z').getUTCDay()+6)%7];
 for(const c of p.courts){if(!['OK','ERROR'].includes(c.status)||!Array.isArray(c.slots)||c.status==='ERROR'&&c.slots.length||c.slots.some(t=>!time(t)||t<window.first||t>window.last||t+':00'<=localClock(acquired).time))throw Error('INVALID_COURT_SLOTS');}
 if((p.status==='PARTIAL')!==p.courts.some(c=>c.status==='ERROR'))throw Error('INVALID_STATUS');
 return structuredClone(p);
}
export function projectDynamic(p:DynamicPayload,cycle:Cycle,now:number){
 if(p.status!=='SUCCESS'||p.cycle_id!==cycle.id||p.configuration_revision!==cycle.settings.revision||p.date!==localClock(now).date||now-Date.parse(p.acquired_at)>86400000||Date.parse(p.acquired_at)>now)return {state:'unavailable' as const,date:null,acquiredAt:null,venues:[],total:0,venueCount:0};
 const result=venues.flatMap((id,i)=>{const slots=[...new Set(p.courts.filter(c=>cycle.courts.some(f=>f.id===c.id&&f.venue===id)).flatMap(c=>c.slots))].filter(t=>t+':00'>localClock(now).time).sort();return slots.length?[{id,name:names[i],slots}]:[];});
 const total=result.reduce((n,v)=>n+v.slots.length,0);
 return {state:total?'available' as const:'empty' as const,date:p.date,acquiredAt:p.acquired_at,venues:result,total,venueCount:result.length};
}
export function graphicCapacity(list:{id:string;slots:string[]}[]){const exceeded=list.filter(v=>v.slots.length>(v.id==='revello'?4:8)).map(v=>v.id);return {eligible:exceeded.length===0&&list.reduce((n,v)=>n+v.slots.length,0)<=36,exceeded};}
