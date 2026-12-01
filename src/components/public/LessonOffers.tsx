'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarDays, Clock3, MapPin } from 'lucide-react';
import { lessonContactUrl, lessonGroupLabels, lessonPresentation, lessonPublicSchedule, lessonPublicTitle, type PublicLessonOffer } from '@/lib/lessons';
import css from './LessonOffers.module.css';

function useOffers() {
  const [offers, setOffers] = useState<PublicLessonOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/lessons', { cache: 'no-store', signal: controller.signal })
      .then(async r => { if (!r.ok) throw Error('Unavailable'); return r.json(); })
      .then(data => setOffers(Array.isArray(data.data) ? data.data : []))
      .catch(e => { if (e.name !== 'AbortError') setFailed(true); })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!offers.length) return;
    const expire = () => setOffers(current => current.filter(offer => Date.parse(offer.starts_at) > Date.now()));
    const next = Math.min(...offers.map(offer => Date.parse(offer.starts_at)));
    const timer = setTimeout(expire, Math.max(0, Math.min(next - Date.now() + 10, 2_147_483_647)));
    document.addEventListener('visibilitychange', expire);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', expire); };
  }, [offers]);
  return { offers, loading, failed };
}

export function LessonHomeCard({ className }: { className?: string }) {
  const { offers } = useOffers();
  if (!offers.length) return null;
  return <section className={className} aria-label="Lezioni disponibili">
    <Link href="/lezioni" className={css.homeCard}>
      <span className={css.homeIcon}><CalendarDays size={26} aria-hidden /></span>
      <strong className={css.homeTitle}>Lezioni disponibili</strong>
      <ArrowRight size={22} aria-hidden />
    </Link>
  </section>;
}

export function LessonPublicPage() {
  const { offers, loading, failed } = useOffers();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    const refresh = () => setNow(Date.now());
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  return <main className={css.page}>
    <Link href="/" className={css.back}>← Home</Link>
    <header className={css.header}><p>LE PADELLERIE MOVI</p><h1>Lezioni disponibili</h1><span>Trova l’occasione giusta e contatta direttamente il maestro.</span></header>
    {loading ? <p>Caricamento disponibilità…</p> : failed ? <p role="alert">Le proposte non sono disponibili ora. Riprova più tardi.</p> : <>
      {!offers.length ? <p>Nessuna proposta futura disponibile.</p> : <div className={css.grid}>{offers.map(offer => {
        const contact = lessonContactUrl(offer);
        const title = lessonPublicTitle(offer.kind).split(' ');
        const schedule = lessonPublicSchedule(offer, now);
        const style = { '--lesson-color': lessonPresentation[offer.kind].color } as CSSProperties;
        return <article className={css.card} style={style} key={offer.id}>
          <div className={css.body}><div className={css.content}>
            <h2 className={css.commercialTitle}>{title[0]} <span>{title.slice(1).join(' ')}</span></h2>
            <h3 className={css.teacherName}>{offer.teacher?.full_name}</h3>
            <p className={css.qualification}>{offer.teacher?.qualification}</p>
            <p className={css.description}>{offer.description}</p>
            <hr className={css.divider}/>
            <div className={css.infoRow}><CalendarDays size={18} aria-hidden/><div>{schedule.reinforcement && <strong className={css.reinforcement}>{schedule.reinforcement}</strong>}<time dateTime={offer.starts_at}>{schedule.date}</time></div></div>
            <div className={css.infoRow}><Clock3 size={18} aria-hidden/><div className={css.timeRow}><span>{schedule.time}</span></div></div>
            <div className={css.infoRow}><MapPin size={18} aria-hidden/><span>{offer.venue}</span></div>
            {offer.seats_available !== null && <p className={css.seats}>{offer.seats_available} {offer.seats_available === 1 ? 'posto disponibile' : 'posti disponibili'}</p>}
            {offer.level && <p className={css.level}>Livello: {offer.level[0].toUpperCase() + offer.level.slice(1)}</p>}
            {offer.audience_group && <p className={css.group}>Gruppo: {lessonGroupLabels[offer.audience_group]}</p>}
          </div>
            {contact && <a className={css.contact} href={contact} target="_blank" rel="noopener noreferrer">Contatta il maestro <ArrowRight size={18} aria-hidden /></a>}
          </div>
        </article>;
      })}</div>}
    </>}
  </main>;
}
