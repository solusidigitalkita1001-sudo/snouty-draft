/** Denah cluster yang bisa digeser (permintaan pemilik 2026-12-26). */
import { computeNetwork, networkSchematic } from '@snouty/engineering';
import type { FlowSchematic } from '@snouty/shared-types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SchematicView } from './schematic-view';

const cluster = () =>
  networkSchematic(
    { routeLengthM: 16, family: 'PVC AW', source: 'PDAM' },
    computeNetwork({ connections: 12, routeLengthM: 16, staticHeadM: 4 }),
    'x',
    'id',
  ) as FlowSchematic;

describe('SitePlanCanvas', () => {
  it('rumah digeser: panjangnya langsung berubah, ukurannya menunggu, lalu denahnya dikirim', async () => {
    const onArrange = vi.fn().mockResolvedValue(true);
    render(<SchematicView schematic={cluster()} onArrange={onArrange} />);
    expect(screen.getByText('60 m')).toBeTruthy();
    const house = screen.getByRole('button', { name: 'Rumah 1' });
    fireEvent.pointerDown(house, { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(house, { clientX: 100, clientY: 20 });
    fireEvent.pointerUp(house);
    expect(screen.queryByText('60 m')).toBeNull();
    expect(screen.getAllByText('menunggu dihitung ulang').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Hitung ulang dengan denah ini' }));
    await waitFor(() => expect(onArrange).toHaveBeenCalledTimes(1));
    expect(onArrange.mock.calls[0]![0].houses[0].y).toBeLessThan(-5);
  });

  it('papan ketik: panah menggeser, Batalkan mengembalikan', () => {
    render(<SchematicView schematic={cluster()} onArrange={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Rumah 1' }), { key: 'ArrowUp' });
    expect(screen.getByText('61 m')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Batalkan' }));
    expect(screen.getByText('60 m')).toBeTruthy();
  });

  it('gagal tersimpan: geserannya tetap ada dan pengguna diberi tahu', async () => {
    render(<SchematicView schematic={cluster()} onArrange={vi.fn().mockResolvedValue(false)} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Rumah 1' }), { key: 'ArrowUp' });
    fireEvent.click(screen.getByRole('button', { name: 'Hitung ulang dengan denah ini' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('61 m')).toBeTruthy();
  });

  it('tautan bagikan: denahnya diam, tanpa tombol', () => {
    render(<SchematicView schematic={cluster()} />);
    expect(screen.queryByRole('button', { name: 'Rumah 1' })).toBeNull();
    expect(screen.getByText('PDAM')).toBeTruthy();
  });

  it('perbesar dan perkecil: berhenti di denah utuh', () => {
    render(<SchematicView schematic={cluster()} />);
    const out = screen.getByRole<HTMLButtonElement>('button', { name: 'Perkecil denah' });
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar denah' }));
    expect(out.disabled).toBe(false);
    for (let i = 0; i < 6 && !out.disabled; i += 1) fireEvent.click(out);
    expect(out.disabled).toBe(true);
  });
});
