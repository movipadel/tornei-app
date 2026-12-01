import { requireOperatorPagePermission } from '@/lib/operatorPageAuthorization';
import { DailySlotsStaff } from './DailySlotsStaff';

export default async function Page() {
  await requireOperatorPagePermission('daily_slots.view');
  return <DailySlotsStaff />;
}
