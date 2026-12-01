import type { Metadata } from 'next';
import { LessonPublicPage } from '@/components/public/LessonOffers';

export const metadata: Metadata = { title: 'Lezioni disponibili' };
export default function Page() { return <LessonPublicPage />; }
