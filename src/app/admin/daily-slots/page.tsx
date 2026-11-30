import {notFound} from 'next/navigation';
import {getCurrentOperator} from '@/lib/operatorAuthorization';
import DailySlotsControl from '@/components/admin/DailySlotsControl';
export default async function Page(){const operator=await getCurrentOperator();if(operator?.role!=='admin')notFound();return <DailySlotsControl/>;}
