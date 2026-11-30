"use client";
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {ArrowRight,CalendarDays,MapPin,ExternalLink} from 'lucide-react';
import {PublicCard,PublicState,publicStyles} from './PublicPrimitives';
import {currentAvailability,unavailable,showAvailabilityCard} from '@/lib/dailySlots';
import css from './DailySlots.module.css';

function useAvailability(){
 const [raw,setRaw]=useState<unknown>(null),[now,setNow]=useState<number|null>(null),[loading,setLoading]=useState(true);
 useEffect(()=>{
  const controller=new AbortController();let active=true;
  const refresh=async()=>{try{const r=await fetch('/api/disponibilita',{cache:'no-store',signal:controller.signal});const data=r.ok?await r.json():null;if(active)setRaw(data);}catch{if(active)setRaw(null);}finally{if(active){setLoading(false);setNow(Date.now());}}};
  void refresh();const tick=window.setInterval(()=>setNow(Date.now()),1000);
  const poll=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},60000);
  const visible=()=>{setNow(Date.now());if(document.visibilityState==='visible')void refresh();};document.addEventListener('visibilitychange',visible);
  return()=>{active=false;controller.abort();clearInterval(tick);clearInterval(poll);document.removeEventListener('visibilitychange',visible);};
 },[]);
 return {data:now===null?unavailable():currentAvailability(raw,now),loading};
}
export function DailySlotsCard({className}:{className?:string}){
 const {data,loading}=useAvailability();
 if(!showAvailabilityCard(data,loading))return null;
 return <section className={className} aria-label="Disponibilità di oggi"><Link href="/disponibilita" className={css.cardLink} aria-label={`Disponibilità di oggi, ${data.total} orari in ${data.venueCount} Padellerie`}><PublicCard className={css.homeCard}>
  <span className={css.calendar}><CalendarDays size={25} aria-hidden/></span>
  <div className={css.cardCopy}><h2>Disponibilità di oggi</h2><p><strong>{data.total}</strong> orari disponibili in <strong>{data.venueCount}</strong> Padellerie</p></div>
  <ArrowRight className={css.arrow} size={22} aria-hidden/>
 </PublicCard></Link></section>;
}
export function DailySlotsDetail(){
 const {data,loading}=useAvailability();
 return <main className={css.page}>
  <Link href="/" className={css.back}>← Home</Link>
  <header className={css.header}><span className={css.eyebrow}>LE PADELLERIE MOVI</span><h1>Disponibilità di oggi</h1>
  {data.acquiredAt&&<p>Ultima acquisizione: <time dateTime={data.acquiredAt}>{new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',day:'2-digit',month:'long',hour:'2-digit',minute:'2-digit'}).format(new Date(data.acquiredAt))}</time></p>}</header>
  {loading?<PublicState kind="loading" title="Verifica disponibilità" message="Un momento…"/>:data.state==='unavailable'?<PublicState kind="warning" title="Disponibilità non disponibili" message="Non è ancora disponibile un’acquisizione valida per oggi. Puoi consultare Wansport."/>:<>
   <div className={css.summary}><strong>{data.total}</strong><span>orari disponibili<br/>in {data.venueCount} Padellerie</span></div>
   {data.state==='empty'?<PublicState kind="empty" title="Nessun orario disponibile" message="L’ultima acquisizione valida non contiene altri orari per oggi."/>:<div className={css.venues}>{data.venues.map(v=><PublicCard key={v.id} className={css.venue}><h2><MapPin size={22} aria-hidden/><span>{v.name}</span></h2><div className={css.chips} aria-label={`Orari ${v.name}`}>{v.slots.map(t=><span className={css.chip} key={t}>{t}</span>)}</div></PublicCard>)}</div>}
  </>}
  <a className={`${publicStyles.button} ${publicStyles.primary} ${css.booking}`} href="https://wansport.com/venues" target="_blank" rel="noopener noreferrer">Prenota su Wansport <ExternalLink size={17} aria-hidden/></a>
 </main>;
}
