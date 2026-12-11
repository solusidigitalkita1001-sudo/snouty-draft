/** Video Instagram Pralon (P41-02). Akses diperiksa API per peran. */
import { DashboardShell } from '../../../components/dashboard/dashboard-shell';
import { VideoPanel } from '../../../components/dashboard/video-panel';

export default function Page() {
  return (
    <DashboardShell section="videos">
      <VideoPanel />
    </DashboardShell>
  );
}
