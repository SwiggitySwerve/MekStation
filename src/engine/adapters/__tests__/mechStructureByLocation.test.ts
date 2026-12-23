/**
 * BattleMech internal structure must match MegaMek `48fcb2f64` in both engine
 * paths: the compendium adapter and the simulation runner hydration.
 * `Mek.autoSetInternal` covers 10-200 t; `QuadMek.setInternal`
 * (QuadMek.java:311-314) gives all four legs leg points, and
 * `TripodMek.setInternal` gives the center leg leg points. Quad front legs
 * occupy the arm slots, so they land on left_arm/right_arm.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import { GameSide } from '@/types/gameplay';
import { createDamageState } from '@/utils/gameplay/damage';

const catalog = getNodeCanonicalUnitService();
function load(ref: string): IFullUnit {
  const unit = catalog.getByIdSync(ref);
  if (!unit) throw new Error(`Missing fixture ${ref}`);
  return unit;
}

/** H, CT, side torso, arm, leg: one Mek.autoSetInternal row. */
type Row = readonly [number, number, number, number, number];

function biped([h, ct, t, arm, leg]: Row): Record<string, number> {
  return {
    head: h,
    center_torso: ct,
    left_torso: t,
    right_torso: t,
    left_arm: arm,
    right_arm: arm,
    left_leg: leg,
    right_leg: leg,
  };
}

function quad(row: Row): Record<string, number> {
  const leg = row[4];
  return { ...biped(row), left_arm: leg, right_arm: leg };
}

function tripod(row: Row): Record<string, number> {
  return { ...biped(row), center_leg: row[4] };
}

const enginePaths: readonly [
  string,
  (unit: IFullUnit) => Readonly<Record<string, number>>,
][] = [
  ['compendium adapter', (unit) => adaptUnitFromData(unit).structure],
  [
    'simulation runner',
    (unit) =>
      runnerConstruction({
        runnerUnitId: 'u1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        fullUnit: unit,
        aiWeapons: [],
      }).state.structure,
  ],
];

const cases: readonly [string, string, Record<string, number>][] = [
  ['Goliath GOL-1H (80 t quad)', 'goliath-gol-1h', quad([3, 25, 17, 13, 17])],
  [
    'Celerity CLR-02-X-D (15 t quad)',
    'celerity-clr-02-x-d',
    quad([3, 5, 4, 2, 3]),
  ],
  ['Arion (35 t QuadVee)', 'arion-unknown', quad([3, 11, 8, 6, 8])],
  [
    'Ares ARS-V1 Zeus (135 t tripod)',
    'ares-ars-v1-zeus',
    tripod([4, 41, 28, 22, 28]),
  ],
  [
    'Poseidon PSD-V2 (125 t tripod)',
    'poseidon-psd-v2',
    tripod([4, 38, 26, 21, 26]),
  ],
  [
    'Malice MAL-Y-SH-RISC (105 t biped)',
    'malice-mal-y-sh-risc',
    biped([4, 32, 22, 17, 22]),
  ],
  ['Omega SHP-4X (150 t biped)', 'omega-shp-4x', biped([4, 45, 32, 25, 32])],
  ['Orca OC-1X (200 t biped)', 'orca-oc-1x', biped([4, 60, 42, 33, 42])],
  [
    'EXO HMX-1 HaulerMech (10 t biped)',
    'exo-hmx-1-haulermech',
    biped([3, 4, 3, 1, 2]),
  ],
  [
    'Atlas AS7-D (100 t biped, unchanged)',
    'atlas-as7-d',
    biped([3, 31, 21, 17, 21]),
  ],
  [
    'Shadow Hawk LAM SHD-X1 (55 t LAM, unchanged)',
    'shadow-hawk-lam-shd-x1',
    biped([3, 18, 13, 9, 13]),
  ],
];

describe.each(enginePaths)('%s', (_path, structureOf) => {
  it.each(cases)('builds MegaMek structure for %s', (_name, id, expected) => {
    expect(structureOf(load(id))).toEqual(expected);
  });
});

describe('createDamageState', () => {
  it('uses the superheavy row for a 200 t Mek', () => {
    const state = createDamageState(
      200,
      {} as Parameters<typeof createDamageState>[1],
      {} as Parameters<typeof createDamageState>[2],
    );
    expect(state.structure).toMatchObject({
      head: 4,
      center_torso: 60,
      center_torso_rear: 60,
      left_torso_rear: 42,
      left_arm: 33,
      left_leg: 42,
    });
  });
});
