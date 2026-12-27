/** Target pemakaian (P42-52). Akses diperiksa API per peran. */
import { DashboardShell } from '../../../components/dashboard/dashboard-shell';
import { TargetsPanel } from '../../../components/dashboard/targets-panel';

export default function Page() {
  return (
    <DashboardShell section="targets">
      <TargetsPanel />
    </DashboardShell>
  );
}
