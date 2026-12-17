import type { Metadata } from 'next';
import { DashboardView } from '../../components/account/DashboardView';

export const metadata: Metadata = { title: 'Your websites — Aakaar' };

export default function DashboardPage() {
  return <DashboardView />;
}
