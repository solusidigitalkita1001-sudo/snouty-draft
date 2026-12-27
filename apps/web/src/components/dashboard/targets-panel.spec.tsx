/** P42-52 — layar Target: angka, targetnya, dan bulan yang bisa digeser. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchUsage: vi.fn() }));
vi.mock('./dashboard-api', () => api);
const { TargetsPanel } = await import('./targets-panel');

const target = (key: string, unit: string, value: number | null, goal: number, met: unknown) => ({
  key,
  unit,
  value,
  target: goal,
  met,
  part: 9,
  total: 40,
});
const report = (month: string, more = {}) => ({
  kind: 'ok',
  value: {
    month,
    currentMonth: '2027-02',
    beforeTargets: false,
    targets: [
      target('consultations', 'count', 160, 150, true),
      target('accounts', 'percent', 22.5, 25, false),
      target('reports', 'percent', 41, 40, true),
      target('won', 'percent', null, 15, null),
      target('wrong', 'count', 3, 2, false),
    ],
    ...more,
  },
});
beforeEach(() => api.fetchUsage.mockReset().mockResolvedValue(report('2027-02')));

it('tiap angka tampil bersama target dan penilaiannya', async () => {
  render(<TargetsPanel />);
  expect(await screen.findByText('Februari 2027')).toBeTruthy();
  const text = document.body.textContent;
  for (const part of ['160', 'Target 150', '22,5%', '9 dari 40 tamu', 'Lewat batas'])
    expect(text).toContain(part);
  expect(text).toContain('Belum ada penawaran yang keluar');
  expect(screen.getAllByText('Tercapai')).toHaveLength(2);
});

it('bulan lalu bisa dibuka; bulan yang belum datang tidak', async () => {
  render(<TargetsPanel />);
  const later = await screen.findByRole('button', { name: 'Bulan berikutnya' });
  expect((later as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Bulan sebelumnya' }));
  await waitFor(() => expect(api.fetchUsage).toHaveBeenLastCalledWith('2027-01'));
});

it('sebelum target berlaku: diberi tahu, tanpa penilaian', async () => {
  api.fetchUsage.mockResolvedValue(
    report('2026-12', { currentMonth: '2026-12', beforeTargets: true }),
  );
  render(<TargetsPanel />);
  expect(await screen.findByText(/berlaku mulai Januari 2027/)).toBeTruthy();
  expect(screen.queryByText('Tercapai')).toBeNull();
  const earlier = screen.getByRole('button', { name: 'Bulan sebelumnya' });
  expect((earlier as HTMLButtonElement).disabled).toBe(true);
});

it('gagal dimuat: bisa dicoba lagi', async () => {
  api.fetchUsage.mockResolvedValueOnce({ kind: 'error' });
  render(<TargetsPanel />);
  fireEvent.click((await screen.findByRole('alert')).querySelector('button')!);
  expect(await screen.findByText('Februari 2027')).toBeTruthy();
});
