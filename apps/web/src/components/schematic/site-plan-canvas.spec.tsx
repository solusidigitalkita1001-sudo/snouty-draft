/** Denah cluster yang bisa digeser (permintaan pemilik 2026-12-26). */
import { computeNetwork, computePond, networkSchematic, pondSchematic } from '@snouty/engineering';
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

describe('denah kolam (uji tim 2026-12-30)', () => {
  const pond = (ponds = 1) => {
    const input = { lengthM: 6, widthM: 4, ponds };
    return pondSchematic(input, computePond(input), 'x', 'id') as FlowSchematic;
  };

  it('kolam, pipa, dan saluran buangnya tergambar; panjangnya sama dengan daftar bahan', () => {
    render(<SchematicView schematic={pond(3)} onArrange={vi.fn()} />);
    for (const name of ['Kolam 1', 'Kolam 3', 'Saluran buang', 'Jalur pipa 1']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    // 10 m ke kolam pertama + 2 × 5 m + 3 × 2 m turunan.
    expect(screen.getByText('26 m')).toBeTruthy();
  });

  it('saluran buang digeser: pipa kurasnya memanjang, ukurannya tetap, denahnya terkirim', async () => {
    const onArrange = vi.fn().mockResolvedValue(true);
    render(<SchematicView schematic={pond()} onArrange={onArrange} />);
    expect(screen.getByText('5,3 m')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Saluran buang' }), { key: 'ArrowDown' });
    expect(screen.getByText('6,3 m')).toBeTruthy();
    expect(screen.queryByText('menunggu dihitung ulang')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hitung ulang dengan denah ini' }));
    await waitFor(() => expect(onArrange).toHaveBeenCalledTimes(1));
    expect(onArrange.mock.calls[0]![0].channel[0].y).toBe(10);
  });

  it('pipanya digeser: kolamnya tinggal di tempat', () => {
    render(<SchematicView schematic={pond()} onArrange={vi.fn()} />);
    expect(screen.getByText('12 m')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Jalur pipa 1' }), { key: 'ArrowUp' });
    expect(screen.getByText('13 m')).toBeTruthy();
  });

  it('tautan bagikan: denahnya diam', () => {
    render(<SchematicView schematic={pond()} />);
    expect(screen.queryByRole('button', { name: 'Kolam 1' })).toBeNull();
    expect(screen.getAllByText('Saluran buang').length).toBeGreaterThan(0);
    expect(screen.queryByText(/riser/)).toBeNull();
  });
});
