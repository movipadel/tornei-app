import { guardOperatorPermission } from '@/lib/operatorAuthorization';
import { dailySlotsBridge } from '@/lib/daily-slots/admin-bridge.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await guardOperatorPermission('daily_slots.view');
  if (denied) return denied;
  const current = await dailySlotsBridge('admin');
  if (!current.ok) return new Response(null, { status: 503 });
  try {
    const data = await current.json();
    if (data?.today?.posterValid !== true) return new Response(null, { status: 404 });
  } catch { return new Response(null, { status: 503 }); }
  return dailySlotsBridge('poster');
}
