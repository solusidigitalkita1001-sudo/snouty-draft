/** P42-48 — layar "Penilaian jawaban": pertanyaan, jawaban, alasan, dan tanda sudah ditangani. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchFeedback: vi.fn(), markFeedbackHandled: vi.fn() }));
vi.mock('./dashboard-api', () => api);
const { FeedbackPanel } = await import('./feedback-panel');

const item = {
  messageId: 'M1',
  question: 'pvc aw itu apa',
  answer: 'Kelas **AW** untuk air bertekanan.',
  reason: 'incomplete',
  createdAt: '2026-12-27T08:00:00.000Z',
};
beforeEach(() => {
  api.fetchFeedback
    .mockReset()
    .mockResolvedValue({ kind: 'ok', value: { days: 90, up: 3, down: 1, items: [item] } });
  api.markFeedbackHandled.mockReset().mockResolvedValue(null);
});

it('menampilkan pertanyaan, jawaban, dan alasannya dengan kata biasa', async () => {
  render(<FeedbackPanel />);
  expect(await screen.findByText('pvc aw itu apa')).toBeTruthy();
  expect(screen.getByText('Kelas AW untuk air bertekanan.')).toBeTruthy();
  expect(screen.getByText('Kurang lengkap')).toBeTruthy();
  expect(document.body.textContent).toContain('75%');
  expect(document.body.textContent).not.toContain('incomplete');
});

it('ditandai sudah ditangani lalu daftarnya dimuat ulang', async () => {
  render(<FeedbackPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'Tandai sudah ditangani' }));
  await waitFor(() => expect(api.fetchFeedback).toHaveBeenCalledTimes(2));
  expect(api.markFeedbackHandled).toHaveBeenCalledWith('M1', true);
});

it('gagal ditandai: diberi tahu, daftarnya tetap', async () => {
  api.markFeedbackHandled.mockResolvedValue('error');
  render(<FeedbackPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'Tandai sudah ditangani' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByText('pvc aw itu apa')).toBeTruthy();
});
