import type { Schematic, SchematicNode } from '@snouty/shared-types';
import { describe, expect, it } from 'vitest';
import { countsAfterMove, perFloorCounts } from './move-fixture';

const tracked = {
  value: 0,
  provenance: 'ASSUMED',
  source: 'default_applied',
  updatedAt: '',
} as const;

function fixture(
  code: string,
  floorLevel: number,
  kind: NonNullable<SchematicNode['kind']>,
  count = 1,
): SchematicNode {
  return {
    id: `fx-${code}`,
    type: 'fixture',
    floorLevel,
    code,
    kind,
    count,
    provenance: 'ASSUMED',
  };
}

const schematic: Schematic = {
  floors: [2, 1].map((level) => ({
    level,
    label: `LANTAI ${level}`,
    shortLabel: `LT ${level}`,
    elevation: tracked,
    elevationLabel: '',
  })),
  nodes: [
    { id: 'src', type: 'water_source', floorLevel: 'roof', provenance: 'ASSUMED' },
    fixture('KM-2A', 2, 'bathrooms'),
    fixture('KM-1A', 1, 'bathrooms'),
    fixture('WF-1', 1, 'basins', 2),
    fixture('DP-1', 1, 'kitchens'),
    // Urinoir tidak membawa jenis: letaknya bukan milik pengguna.
    { id: 'fx-UR-1', type: 'fixture', floorLevel: 1, code: 'UR-1', provenance: 'ASSUMED' },
  ],
  segments: [],
  groundLevel: '±0.00',
  titleBlock: { drawing: 'SK-01 AIR BERSIH', scale: 'NTS', floorHeight: '', source: '' },
};

describe('moving a fixture to another floor', () => {
  it('counts each kind per floor from the drawing, floor 1 first', () => {
    expect(perFloorCounts(schematic, 'bathrooms')).toEqual([1, 1]);
    expect(perFloorCounts(schematic, 'basins')).toEqual([2, 0]);
    expect(perFloorCounts(schematic, 'taps')).toEqual([0, 0]);
  });

  it('moves one unit and keeps the total', () => {
    expect(countsAfterMove(schematic, { kind: 'kitchens', from: 1, to: 2 })).toEqual([0, 1]);
    // A grouped box moves one at a time.
    expect(countsAfterMove(schematic, { kind: 'basins', from: 1, to: 2 })).toEqual([1, 1]);
  });

  it('refuses a move that has nothing to move or nowhere to go', () => {
    expect(countsAfterMove(schematic, { kind: 'kitchens', from: 2, to: 1 })).toBeNull();
    expect(countsAfterMove(schematic, { kind: 'kitchens', from: 1, to: 1 })).toBeNull();
    expect(countsAfterMove(schematic, { kind: 'kitchens', from: 1, to: 3 })).toBeNull();
  });
});
