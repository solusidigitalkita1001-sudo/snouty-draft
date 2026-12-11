/** Pertanyaan tak terjawab (P41-01). Akses diperiksa API per peran. */
import { DashboardShell } from '../../../components/dashboard/dashboard-shell';
import { UnansweredPanel } from '../../../components/dashboard/unanswered-panel';

export default function Page() {
  return (
    <DashboardShell section="unanswered">
      <UnansweredPanel />
    </DashboardShell>
  );
}
