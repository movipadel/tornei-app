import {NextResponse} from 'next/server';
import {getAvailability} from '@/lib/daily-slots/reader.mjs';
import {dailySlotsBridge} from '@/lib/daily-slots/admin-bridge.mjs';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(){if(process.env.DAILY_SLOTS_DYNAMIC_ENABLED==='REVIEWED_1_1'){const r=await dailySlotsBridge('availability');if(r.ok)return r;return NextResponse.json({policy:'configured-v1',state:'unavailable',date:null,acquiredAt:null,venues:[],total:0,venueCount:0},{headers:{'Cache-Control':'no-store'}});}return NextResponse.json(await getAvailability(),{headers:{'Cache-Control':'no-store'}});}
