import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Panel, initials } from './panel';

describe('Panel', () => {
  it('carries its title, caption, head action and footnote around the body', () => {
    render(
      <Panel
        icon={<svg />}
        title="Konteks"
        caption="3 konsultasi"
        action={<button type="button">Susun ulang</button>}
        note="Disusun dari percakapan terakhir."
      >
        <p>Rumah dua lantai di Sidoarjo.</p>
      </Panel>,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Konteks' })).toBeTruthy();
    expect(screen.getByText('3 konsultasi')).toBeTruthy();
    // Tombolnya duduk di kepala kartu, bukan di badannya.
    expect(screen.getByRole('button', { name: 'Susun ulang' }).closest('header')).not.toBeNull();
    expect(screen.getByText('Rumah dua lantai di Sidoarjo.').closest('header')).toBeNull();
    expect(screen.getByText('Disusun dari percakapan terakhir.')).toBeTruthy();
  });

  it('leaves out the caption, action and footnote it was not given', () => {
    const { container } = render(
      <Panel icon={<svg />} title="Status">
        <p>Baru</p>
      </Panel>,
    );

    expect(container.querySelector('header')?.children).toHaveLength(2);
    expect(container.querySelector('section')?.children).toHaveLength(2);
  });
});

describe('initials', () => {
  it('takes the first letter of two words, or two letters of a single one', () => {
    expect(initials('Leo Pratama')).toBe('LP');
    expect(initials('nadia')).toBe('NA');
  });
});
