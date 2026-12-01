import { timingSafeEqual } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const a = Buffer.from(secret ?? '');
  const b = Buffer.from(supplied);
  if (!a.length || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (process.env.MOVI_LESSONS_CLEANUP_ENABLED !== 'true') return Response.json({ enabled: false }, { status: 503 });
  const { data, error } = await supabaseAdmin().rpc('movi_lesson_cleanup_expired', { p_limit: 500 });
  if (error) return Response.json({ error: 'Cleanup failed' }, { status: 503 });
  return Response.json({ removed: data }, { headers: { 'Cache-Control': 'no-store' } });
}
