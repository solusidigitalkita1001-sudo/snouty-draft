/** Penilaian jawaban (P42-48). Akses diperiksa API per peran. */
import { DashboardShell } from '../../../components/dashboard/dashboard-shell';
import { FeedbackPanel } from '../../../components/dashboard/feedback-panel';

export default function Page() {
  return (
    <DashboardShell section="feedback">
      <FeedbackPanel />
    </DashboardShell>
  );
}
