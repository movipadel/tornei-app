import { requireOperatorPagePermission } from '@/lib/operatorPageAuthorization';
import { LessonsDashboard } from './LessonsDashboard';

export default async function Page() {
  const operator = await requireOperatorPagePermission('lessons.manage');
  return <LessonsDashboard isAdmin={operator.role === 'admin'} />;
}
