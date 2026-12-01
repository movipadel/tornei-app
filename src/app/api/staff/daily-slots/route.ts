import { guardOperatorPermission } from '@/lib/operatorAuthorization';
import { dailySlotsBridge } from '@/lib/daily-slots/admin-bridge.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await guardOperatorPermission('daily_slots.view');
  if (denied) return denied;
  const upstream = await dailySlotsBridge('admin');
  if (!upstream.ok) return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  try {
    const data = await upstream.json();
    const today = data?.today;
    if (!today || !Array.isArray(today.venues)) throw Error('Invalid projection');
    const venues = today.venues.slice(0, 20).map((venue: { name?: unknown; slots?: unknown }) => ({
      name: typeof venue.name === 'string' ? venue.name : '',
      slots: Array.isArray(venue.slots) ? venue.slots.filter((slot: unknown) => typeof slot === 'string').slice(0, 30) : [],
    }));
    return Response.json({ today: {
      at: typeof today.at === 'string' ? today.at : null,
      total: Number.isInteger(today.total) ? today.total : 0,
      venues, posterValid: today.posterValid === true,
      posterUrl: today.posterValid === true ? '/api/staff/daily-slots/poster' : null,
    } }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
}
