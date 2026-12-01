'use client';
/* eslint-disable @next/next/no-img-element -- The local poster Blob bypasses image processing. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import Link from 'next/link';
import { CalendarDays, Clock3, ImagePlus, MapPin } from 'lucide-react';
import { lessonFormEndTime, lessonGroupLabels, lessonGroups, lessonGuidedDescription, lessonPresentation, lessonPublicSchedule, lessonShareText, type LessonGroup, type LessonKind, type LessonLevel, type LessonOffer, type LessonTeacher, type LessonVenue } from '@/lib/lessons';
import { playerProfileClubs, playerProfileLevels } from '@/lib/playerProfile';
import css from './lessons.module.css';

type Form = { id: string | null; revision: number | null; kind: LessonKind; teacher_id: string; venue: LessonVenue; date: string; time: string; duration_minutes: number; seats_available: number | null; level: LessonLevel | null; audience_group: LessonGroup | null; theme: string; description: string; is_published: boolean };
type Preview = { offerId: string; revision: number; teacherRevision: number; url: string; file: File };
const empty = (): Form => ({ id: null, revision: null, kind: 'disponibile', teacher_id: '', venue: 'Saluzzo', date: todayRome(), time: '', duration_minutes: 90, seats_available: null, level: null, audience_group: null, theme: '', description: '', is_published: true });
const parts = (iso: string) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(p => [p.type, p.value]));
const todayRome = () => { const p = parts(new Date().toISOString()); return `${p.year}-${p.month}-${p.day}`; };
const fromOffer = (offer: LessonOffer): Form => { const p = parts(offer.starts_at); const defaultGuided = offer.kind === 'guidata' && offer.description === lessonGuidedDescription(offer.teacher?.grammatical_gender ?? 'maschile'); return { id: offer.id, revision: offer.revision, kind: offer.kind, teacher_id: offer.teacher_id, venue: offer.venue, date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, duration_minutes: offer.duration_minutes, seats_available: offer.seats_available, level: offer.level, audience_group: offer.audience_group, theme: offer.theme ?? '', description: defaultGuided ? '' : offer.description, is_published: offer.is_published }; };
const niceDate = (iso: string) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'short', day: 'numeric', month: 'long' }).format(new Date(iso));

export function LessonsDashboard({ isAdmin }: { isAdmin: boolean }) {
  const [offers, setOffers] = useState<LessonOffer[]>([]);
  const [teachers, setTeachers] = useState<LessonTeacher[]>([]);
  const [teacherFilter, setTeacherFilter] = useState('all');
  const [form, setForm] = useState<Form>(empty);
  const [area, setArea] = useState<'offers' | 'teachers'>('offers');
  const [teacherForm, setTeacherForm] = useState<LessonTeacher | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [shareText, setShareText] = useState('');
  const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pendingId = useRef<string | null>(null);
  const previewRef = useRef<Preview | null>(null);
  const clearPreview = useCallback(() => { if (previewRef.current) URL.revokeObjectURL(previewRef.current.url); previewRef.current = null; setPreview(null); }, []);
  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current.url); }, []);

  const reload = useCallback(async () => {
    const r = await fetch('/api/admin/lessons', { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) throw Error(j.error || 'Disponibilità non disponibili');
    setOffers(j.data ?? []); setTeachers(j.teachers ?? []);
  }, []);
  useEffect(() => { void reload().catch(e => setError(e.message)); }, [reload]);

  function editForm(patch: Partial<Form>) { setForm(current => ({ ...current, ...patch })); clearPreview(); setMessage(''); }
  function selectOffer(offer: LessonOffer) { setForm(fromOffer(offer)); clearPreview(); setError(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function duplicate(offer: LessonOffer) { setForm({ ...fromOffer(offer), id: null, revision: null, is_published: false }); pendingId.current = null; clearPreview(); setMessage('Verifica data e ora prima di salvare la copia.'); window.scrollTo({ top: 0, behavior: 'smooth' }); }

  async function save(next: Form) {
    setBusy(true); setError(''); setMessage(''); clearPreview();
    try {
      const id = next.id ?? (pendingId.current ??= crypto.randomUUID());
      const url = next.id ? `/api/admin/lessons/${next.id}` : '/api/admin/lessons';
      const r = await fetch(url, { method: next.id ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...next, id, seats_available: next.seats_available, revision: next.revision }) });
      const j = await r.json(); if (!r.ok) throw Error(j.error || 'Salvataggio non riuscito');
      pendingId.current = null; setForm(empty()); await reload();
      setMessage(j.deleted ? 'Disponibilità esaurita: record eliminato definitivamente.' : 'Proposta salvata. La locandina non è stata generata.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Salvataggio non riuscito'); }
    finally { setBusy(false); }
  }

  async function remove(offer: LessonOffer) {
    if (!confirm(`Eliminare definitivamente la disponibilità di ${offer.teacher?.full_name ?? 'questo maestro'}? Non sarà recuperabile.`)) return;
    setBusy(true); setError(''); clearPreview();
    try {
      const r = await fetch(`/api/admin/lessons/${offer.id}?revision=${offer.revision}`, { method: 'DELETE' });
      const j = await r.json(); if (!r.ok) throw Error(j.error || 'Eliminazione non riuscita');
      if (form.id === offer.id) setForm(empty());
      await reload(); setMessage('Disponibilità eliminata definitivamente.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Eliminazione non riuscita'); }
    finally { setBusy(false); }
  }

  async function poster(offer: LessonOffer) {
    setBusy(true); setError(''); clearPreview();
    try {
      const r = await fetch(`/api/admin/lessons/${offer.id}/poster?revision=${offer.revision}`, { cache: 'no-store' });
      if (!r.ok || r.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') throw Error('Locandina non disponibile per i dati attuali');
      const file = new File([await r.blob()], 'MOVI-lezione.jpg', { type: 'image/jpeg' });
      const item = { offerId: offer.id, revision: offer.revision, teacherRevision: offer.teacher?.revision ?? 0, url: URL.createObjectURL(file), file };
      previewRef.current = item; setPreview(item); setShareText(lessonShareText(offer));
    } catch (e) { setError(e instanceof Error ? e.message : 'Locandina non disponibile'); }
    finally { setBusy(false); }
  }

  async function share(download = false) {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      const r = await fetch(`/api/admin/lessons/${preview.offerId}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || j.data?.revision !== preview.revision || j.data?.teacher?.revision !== preview.teacherRevision) { clearPreview(); throw Error('La proposta è cambiata: genera una nuova locandina.'); }
      if (!download && navigator.canShare?.({ files: [preview.file] })) {
        await navigator.share({ files: [preview.file], text: shareText, title: 'MOVI — Lezioni disponibili' });
        setMessage('Condivisione manuale avviata. La consegna non è verificabile.');
      } else {
        const a = document.createElement('a'); a.href = preview.url; a.download = preview.file.name; a.click();
        setMessage('JPEG scaricato. Seleziona personalmente il destinatario e invia il messaggio.');
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Condivisione non disponibile'); }
    finally { setBusy(false); }
  }

  async function saveTeacher() {
    if (!teacherForm) return;
    setBusy(true); setError('');
    try {
      const r = await fetch(`/api/admin/lessons/teachers/${teacherForm.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...teacherForm, contact_authorized: Boolean(teacherForm.whatsapp_public_consent_at) }) });
      const j = await r.json(); if (!r.ok) throw Error(j.error || 'Maestro non salvato');
      setTeacherForm(null); clearPreview(); await reload(); setMessage('Maestro aggiornato.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Maestro non salvato'); }
    finally { setBusy(false); }
  }

  const published = offers.filter(o => o.is_published).length;
  const visibleOffers = offers.filter(o => teacherFilter === 'all' || o.teacher_id === teacherFilter)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id));
  const endTime = lessonFormEndTime(form.date, form.time, form.duration_minutes);
  const selectedTeacher = teachers.find(t => t.id === form.teacher_id);
  const descriptionHint = form.kind === 'tema' ? 'Se vuota, usa il tema tecnico' : form.kind === 'guidata' ? lessonGuidedDescription(selectedTeacher?.grammatical_gender ?? 'maschile') : lessonPresentation[form.kind].description;
  return <main className={css.page}>
    <header className={css.header}><div><Link href={isAdmin ? '/admin' : '/staff'}>← Dashboard</Link><h1>Lezioni disponibili</h1><p>Proposte future dei maestri MOVI. Contatto diretto, senza prenotazioni nell’app.</p></div><div className={css.counter}><strong>{offers.length}</strong> attive · <strong>{published}</strong> pubblicate</div></header>
    <div className={css.tabs}><button type="button" aria-current={area === 'offers' ? 'page' : undefined} onClick={() => setArea('offers')}>Disponibilità</button>{isAdmin && <button type="button" aria-current={area === 'teachers' ? 'page' : undefined} onClick={() => setArea('teachers')}>Maestri</button>}</div>
    {error && <p className={css.error} role="alert">{error}</p>}{message && <p className={css.message} role="status">{message}</p>}
    {area === 'offers' ? <>
      <form className={css.panel} onSubmit={(event: FormEvent) => { event.preventDefault(); void save(form); }}>
        <h2>{form.id ? 'Modifica disponibilità' : 'Nuova disponibilità'}</h2>
        <div className={css.grid}>
          <label>Tipologia<select value={form.kind} onChange={e => editForm({ kind: e.target.value as LessonKind, seats_available: e.target.value === 'disponibile' ? null : e.target.value === 'guidata' ? 3 : 1, description: '' })}>{(Object.keys(lessonPresentation) as LessonKind[]).map(k => <option key={k} value={k}>{lessonPresentation[k].title}</option>)}</select></label>
          <label>Maestro<select required value={form.teacher_id} onChange={e => editForm({ teacher_id: e.target.value })}><option value="">Seleziona maestro</option>{teachers.filter(t => t.is_active).map(t => <option value={t.id} key={t.id}>{t.full_name}</option>)}</select></label>
          <label>Padelleria<select value={form.venue} onChange={e => editForm({ venue: e.target.value as LessonVenue })}>{playerProfileClubs.map(v => <option key={v}>{v}</option>)}</select></label>
          <label>Data<input required type="date" value={form.date} onChange={e => editForm({ date: e.target.value })}/></label>
          <label>Inizio<input required type="time" value={form.time} onChange={e => editForm({ time: e.target.value })}/></label>
          <div className={css.durationField}><label>Durata (minuti)<input required type="number" min="15" max="480" step="15" value={form.duration_minutes} onChange={e => editForm({ duration_minutes: Number(e.target.value) })}/></label><div className={css.durationChoices} role="group" aria-label="Durate rapide">{[60,90,120].map(minutes => <button key={minutes} type="button" aria-pressed={form.duration_minutes === minutes} onClick={() => editForm({ duration_minutes: minutes })}>{minutes} min</button>)}</div></div>
          <label>Posti {form.kind === 'disponibile' ? '(facoltativi)' : '(obbligatori)'}<input type="number" min="0" max={form.kind === 'guidata' ? 3 : 99} value={form.seats_available ?? ''} onChange={e => editForm({ seats_available: e.target.value === '' ? null : Number(e.target.value) })}/></label>
          <label>Livello (facoltativo)<select value={form.level ?? ''} onChange={e => editForm({ level: (e.target.value || null) as LessonLevel | null })}><option value="">Non indicare</option>{playerProfileLevels.map(l => <option key={l} value={l}>{l[0].toUpperCase() + l.slice(1)}</option>)}</select></label>
          <label>Gruppo (facoltativo)<select value={form.audience_group ?? ''} onChange={e => editForm({ audience_group: (e.target.value || null) as LessonGroup | null })}><option value="">Non specificato</option>{lessonGroups.map(group => <option key={group} value={group}>{lessonGroupLabels[group]}</option>)}</select></label>
          {form.kind === 'tema' && <label>Tema tecnico<input required maxLength={180} value={form.theme} onChange={e => editForm({ theme: e.target.value })}/></label>}
        </div>
        <label>Descrizione personalizzata (facoltativa)<textarea maxLength={180} rows={3} value={form.description} onChange={e => editForm({ description: e.target.value })} placeholder={descriptionHint}/></label>
        <output className={css.endTime} aria-live="polite">{endTime ? `Orario completo: ${endTime}` : 'Inserisci data, inizio e durata per vedere l’orario di fine.'}</output>
        <label className={css.checkbox}><input type="checkbox" checked={form.is_published} onChange={e => editForm({ is_published: e.target.checked })}/> Pubblica nell’app</label>
        <p>Salvare non genera locandine e non invia messaggi. Se i posti diventano zero, la proposta viene eliminata definitivamente.</p>
        <div className={css.actions}><button className={css.primary} disabled={busy} type="submit">{form.id ? 'Salva modifiche' : 'Inserisci disponibilità'}</button>{form.id && <button type="button" disabled={busy} onClick={() => { setForm(empty()); pendingId.current = null; clearPreview(); }}>Annulla modifica</button>}</div>
      </form>
      <section><div className={css.listHeading}><h2>Proposte future</h2><label className={css.filter}>Filtra per maestro<select value={teacherFilter} onChange={e => setTeacherFilter(e.target.value)}><option value="all">Tutti i maestri</option>{teachers.map(t => <option key={t.id} value={t.id}>{t.full_name}</option>)}</select></label></div>
        {!offers.length ? <p>Nessuna disponibilità futura.</p> : !visibleOffers.length ? <p>Nessuna proposta per il maestro selezionato.</p> : <div className={css.cards}>{visibleOffers.map(o => <article className={css.offer} key={o.id} style={{ '--lesson-color': lessonPresentation[o.kind].color } as CSSProperties}>
          <div className={css.offerTop}><span className={css.kind}>{lessonPresentation[o.kind].title}</span><span className="admin-badge" data-tone={o.is_published ? 'success' : 'warning'}>{o.is_published ? 'Pubblicata nell’app' : 'Solo condivisione privata'}</span></div>
          <h3>{o.teacher?.full_name}</h3>
          <div className={css.facts}><span><CalendarDays size={17} aria-hidden="true"/>{niceDate(o.starts_at)}</span><span><Clock3 size={17} aria-hidden="true"/>{lessonPublicSchedule(o).time}</span><span><MapPin size={17} aria-hidden="true"/>{o.venue}</span></div>
          {(o.seats_available !== null || o.level || o.audience_group) && <p className={css.details}>{o.seats_available !== null && <span>{o.seats_available} {o.seats_available === 1 ? 'posto disponibile' : 'posti disponibili'}</span>}{o.level && <span>Livello: {o.level}</span>}{o.audience_group && <span>Gruppo: {lessonGroupLabels[o.audience_group]}</span>}</p>}
          <div className={css.actions}><button className={css.primary} disabled={busy} onClick={() => void poster(o)}><ImagePlus size={17} aria-hidden="true"/> Crea locandina</button><button disabled={busy} onClick={() => selectOffer(o)}>Modifica</button><button disabled={busy} onClick={() => duplicate(o)}>Duplica</button>
            <button disabled={busy} onClick={() => void save({ ...fromOffer(o), is_published: !o.is_published })}>{o.is_published ? 'Rimuovi dalla pubblicazione' : 'Pubblica nell’app'}</button>
            <button className={css.danger} disabled={busy} onClick={() => void remove(o)}>Elimina definitivamente</button></div>
        </article>)}</div>}</section>
      {preview && <section className={css.panel}><h2>Anteprima locandina</h2><img className={css.preview} src={preview.url} alt="Locandina della proposta selezionata"/><label>Messaggio WhatsApp<textarea rows={5} value={shareText} onChange={e => setShareText(e.target.value)}/></label><div className={css.actions}><button className={css.primary} disabled={busy} onClick={() => void share()}>Condividi su WhatsApp</button><button disabled={busy} onClick={() => void share(true)}>Scarica JPEG</button><button onClick={clearPreview}>Chiudi anteprima</button></div><p>Seleziona personalmente il destinatario. L’app non registra né verifica la consegna.</p></section>}
    </> : isAdmin && <section className={css.panel}><h2>Maestri</h2><p>Recapito WhatsApp diffuso solo dopo conferma esplicita dell’autorizzazione.</p><div className={css.cards}>{teachers.map(t => <article className={css.offer} key={t.id}><h3>{t.full_name}</h3><p>{t.qualification}</p><p>{t.is_active ? 'Attivo' : 'Disattivato'} · {t.grammatical_gender === 'femminile' ? 'Forma femminile' : 'Forma maschile'}</p><button onClick={() => setTeacherForm(t)}>Gestisci maestro</button></article>)}</div>
      {teacherForm && <div className={css.panel}><h3>{teacherForm.full_name}</h3><div className={css.grid}>
        <label>Nome e cognome<input value={teacherForm.full_name} maxLength={100} onChange={e => setTeacherForm({ ...teacherForm, full_name: e.target.value })}/></label>
        <label>Qualifica<input value={teacherForm.qualification} maxLength={120} onChange={e => setTeacherForm({ ...teacherForm, qualification: e.target.value })}/></label>
        <label>Forma grammaticale<select value={teacherForm.grammatical_gender} onChange={e => setTeacherForm({ ...teacherForm, grammatical_gender: e.target.value as LessonTeacher['grammatical_gender'] })}><option value="maschile">Maschile: il maestro</option><option value="femminile">Femminile: la maestra</option></select></label>
        <label>WhatsApp pubblico (+prefisso internazionale)<input type="tel" value={teacherForm.whatsapp ?? ''} onChange={e => setTeacherForm({ ...teacherForm, whatsapp: e.target.value || null, whatsapp_public_consent_at: null })}/></label>
      </div><label className={css.checkbox}><input type="checkbox" checked={Boolean(teacherForm.whatsapp_public_consent_at)} onChange={e => setTeacherForm({ ...teacherForm, whatsapp_public_consent_at: e.target.checked ? new Date().toISOString() : null })}/> Confermo che il maestro autorizza la pubblicazione di questo recapito WhatsApp.</label>
      <label className={css.checkbox}><input type="checkbox" checked={teacherForm.is_active} onChange={e => setTeacherForm({ ...teacherForm, is_active: e.target.checked })}/> Maestro attivo</label>
      <div className={css.actions}><button className={css.primary} disabled={busy} onClick={() => void saveTeacher()}>Salva maestro</button><button onClick={() => setTeacherForm(null)}>Annulla</button></div></div>}
    </section>}
  </main>;
}
