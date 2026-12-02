import { playerProfileClubs, playerProfileLevels } from './playerProfile';

export const lessonKinds = ['disponibile', 'gruppo', 'tema', 'guidata'] as const;
export type LessonKind = typeof lessonKinds[number];
export type LessonVenue = typeof playerProfileClubs[number];
export type LessonLevel = typeof playerProfileLevels[number];
export const lessonGroups = ['maschile', 'femminile', 'misto'] as const;
export type LessonGroup = typeof lessonGroups[number];
export const lessonGroupLabels: Record<LessonGroup, string> = { maschile: 'Maschile', femminile: 'Femminile', misto: 'Misto' };
export type LessonTeacherGender = 'maschile' | 'femminile';

export const lessonPresentation: Record<LessonKind, { title: string; color: string; description: string }> = {
  disponibile: { title: 'ALLENATI CON ME!', color: '#00C9EC', description: 'Approfitta di questa disponibilità per allenarti da solo o con i tuoi amici!' },
  gruppo: { title: 'UNISCITI AL GRUPPO!', color: '#ED00B5', description: 'Unisciti al gruppo e migliora il tuo padel divertendoti!' },
  tema: { title: 'FOCUS TECNICO', color: '#829AFF', description: '' },
  guidata: { title: 'PARTITA GUIDATA', color: '#FFB340', description: '3 partecipanti + il maestro, che gioca un set in coppia con ognuno.' },
};
export const lessonPublicTitle = (kind: LessonKind) => lessonPresentation[kind].title;

export type LessonTeacher = {
  id: string; renderer_key: 'claudio' | 'erika' | 'lorenzo' | null; full_name: string;
  qualification: string; grammatical_gender: LessonTeacherGender;
  whatsapp: string | null; whatsapp_public_consent_at: string | null;
  has_whatsapp_consent?: boolean;
  has_custom_photo: boolean; is_active: boolean; revision: number;
};
export type LessonOffer = {
  id: string; kind: LessonKind; teacher_id: string; venue: LessonVenue;
  starts_at: string; duration_minutes: number; seats_available: number | null;
  level: LessonLevel | null; audience_group: LessonGroup | null; theme: string | null; description: string;
  is_published: boolean; revision: number; teacher?: LessonTeacher;
};
export type PublicLessonOffer = Pick<LessonOffer, 'id' | 'kind' | 'venue' | 'starts_at' | 'duration_minutes' | 'seats_available' | 'level' | 'audience_group' | 'description'> & {
  teacher: Pick<LessonTeacher, 'full_name' | 'qualification' | 'whatsapp' | 'has_whatsapp_consent'>;
};

const previousGuidedDescription = "3 partecipanti + l'istruttore, che gioca un set in coppia con ognuno.";
const previousGuidedDescriptionTypographic = '3 partecipanti + l’istruttore, che gioca un set in coppia con ognuno.';
export function lessonGuidedDescription(gender: LessonTeacherGender): string {
  return `3 partecipanti + ${gender === 'femminile' ? 'la maestra' : 'il maestro'}, che gioca un set in coppia con ognuno.`;
}
export function lessonEffectiveDescription(offer: Pick<LessonOffer, 'kind' | 'description' | 'teacher'>): string {
  if (offer.kind !== 'guidata') return offer.description;
  if (offer.description !== previousGuidedDescription && offer.description !== previousGuidedDescriptionTypographic && offer.description !== lessonPresentation.guidata.description && offer.description !== lessonGuidedDescription('femminile')) return offer.description;
  return lessonGuidedDescription(offer.teacher?.grammatical_gender ?? 'maschile');
}
export function lessonFormEndTime(date: string, time: string, duration: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(duration) || duration < 15 || duration > 480) return null;
  const nominal = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(nominal)) return null;
  const matches: number[] = [];
  for (let hour = -14; hour <= 14; hour++) {
    const instant = nominal + hour * 3_600_000;
    const local = romeParts(instant);
    if (local.date === date && local.time === time) matches.push(instant);
  }
  if (matches.length !== 1) return null;
  const end = romeParts(matches[0] + duration * 60_000);
  return `${time} – ${end.time}${end.date !== date ? ' (+1 giorno)' : ''}`;
}

const romeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function romeParts(ms: number) {
  const parts = Object.fromEntries(romeFormatter.formatToParts(ms).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, hour: Number(parts.hour), year: parts.year };
}

export function lessonPublicSchedule(offer: Pick<LessonOffer, 'starts_at' | 'duration_minutes'>, now = Date.now()) {
  const start = Date.parse(offer.starts_at);
  const beginning = romeParts(start);
  const ending = romeParts(start + offer.duration_minutes * 60_000);
  const current = romeParts(now);
  const days = Math.round((Date.parse(`${beginning.date}T12:00:00Z`) - Date.parse(`${current.date}T12:00:00Z`)) / 86_400_000);
  // Match the approved renderer thresholds without importing its server-only graphics into the client.
  const reinforcement = days === 0 ? (beginning.hour < 12 ? 'STAMATTINA' : beginning.hour < 18 ? 'OGGI POMERIGGIO' : 'STASERA') : days === 1 ? 'DOMANI' : '';
  const date = new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long',
    ...(beginning.year !== current.year ? { year: 'numeric' } : {}),
  }).format(start).replace(/^\p{L}/u, letter => letter.toLocaleUpperCase('it-IT'));
  const time = `${beginning.time} – ${ending.time}${ending.date !== beginning.date ? ' (+1 giorno)' : ''}`;
  return { reinforcement, date, time, duration: offer.duration_minutes };
}

export function validWhatsapp(value: unknown): value is string {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value);
}

export function lessonEnd(offer: Pick<LessonOffer, 'starts_at' | 'duration_minutes'>): Date {
  return new Date(Date.parse(offer.starts_at) + offer.duration_minutes * 60_000);
}

export function lessonContactUrl(offer: PublicLessonOffer, now = Date.now()): string | null {
  const phone = offer.teacher?.whatsapp;
  if (!offer.teacher?.has_whatsapp_consent || !validWhatsapp(phone)) return null;
  const firstName = offer.teacher.full_name.trim().split(/\s+/u)[0];
  const date = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: 'numeric', month: 'long', ...(romeParts(Date.parse(offer.starts_at)).year !== romeParts(now).year ? { year: 'numeric' } : {}) }).format(new Date(offer.starts_at));
  const time = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(new Date(offer.starts_at));
  const message = `Ciao ${firstName}! Ho visto sull'app MOVI la tua proposta di ${lessonPresentation[offer.kind].title.toLowerCase()} del ${date} alle ${time} a ${offer.venue}. È ancora disponibile?`;
  return `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(message)}`;
}

export function lessonShareText(offer: LessonOffer): string {
  const name = offer.teacher?.full_name ?? 'Il maestro';
  const seats = offer.seats_available;
  const female = offer.teacher?.grammatical_gender === 'femminile';
  switch (offer.kind) {
    case 'disponibile': return `🎾 Voglia di allenarti?\n\n${name} ha una disponibilità per te! Contatta${female ? 'la' : 'lo'} direttamente e organizza la tua prossima lezione in Padelleria.`;
    case 'gruppo': return `🎾 Chi si unisce al gruppo?\n\nAncora ${seats} ${seats === 1 ? 'posto disponibile' : 'posti disponibili'} per allenarsi con ${name}! Contatta direttamente ${female ? 'la maestra' : 'il maestro'} per partecipare.`;
    case 'tema': return `🎾 Miglioriamo il nostro padel!\n\n${name} propone un allenamento dedicato a ${offer.theme}.\n\nTi va di partecipare? Contatta${female ? 'la' : 'lo'} direttamente!`;
    case 'guidata': return `🎾 Ti va di giocare con ${female ? 'la maestra' : 'il maestro'}?\n\n${lessonEffectiveDescription(offer)}\n\nInfo e iscrizioni in privato!`;
  }
}
