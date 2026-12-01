'use client';
/* eslint-disable @next/next/no-img-element -- The protected JPEG is already rendered at its final size. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import css from './daily-slots-staff.module.css';

type Today = { at: string | null; total: number; venues: { name: string; slots: string[] }[]; posterValid: boolean; posterUrl: string | null };

export function DailySlotsStaff() {
  const [today, setToday] = useState<Today | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/staff/daily-slots', { cache: 'no-store', signal: controller.signal })
      .then(async response => { if (!response.ok) throw Error('Disponibilità temporaneamente non disponibili'); return response.json(); })
      .then(data => setToday(data.today))
      .catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, []);
  async function share(download = false) {
    if (!today?.posterValid || !today.posterUrl) return;
    setBusy(true); setError('');
    try {
      const current = await fetch('/api/staff/daily-slots', { cache: 'no-store' });
      const check = current.ok ? await current.json() : null;
      if (!check?.today?.posterValid) throw Error('Locandina non più valida');
      const response = await fetch(today.posterUrl, { cache: 'no-store' });
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') throw Error('Locandina non disponibile');
      const file = new File([await response.blob()], 'MOVI-disponibilita.jpg', { type: 'image/jpeg' });
      if (!download && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Disponibilità MOVI di oggi' });
      } else {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a'); link.href = url; link.download = file.name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Condivisione non disponibile'); }
    finally { setBusy(false); }
  }
  return <main className={css.page}>
    <Link href="/staff">← Dashboard Staff</Link>
    <h1>MOVI DAILY SLOTS</h1><p>Disponibilità di oggi e condivisione manuale della locandina.</p>
    {error && <p role="alert">{error}</p>}
    {!today ? !error && <p>Caricamento…</p> : <>
      <strong>{today.total} orari disponibili</strong>
      {today.at && <p>Aggiornato: {new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(today.at))}</p>}
      <div className={css.venues}>{today.venues.map(venue => <section key={venue.name}><h2>{venue.name}</h2><p>{venue.slots.join(' · ') || 'Nessun orario disponibile'}</p></section>)}</div>
      {today.posterValid && today.posterUrl && <section><h2>Locandina corrente</h2><img className={css.poster} src={today.posterUrl} alt="Locandina DAILY SLOTS corrente"/><div className={css.actions}><button disabled={busy} onClick={() => void share()}>Condividi su WhatsApp</button><button disabled={busy} onClick={() => void share(true)}>Scarica JPEG</button></div><p>Seleziona personalmente il gruppo e conferma l’invio.</p></section>}
    </>}
  </main>;
}
