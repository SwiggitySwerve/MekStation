/**
 * Quad leg presentation parity: the replay pip ring and the in-game record
 * sheet place a quad's legs on the same combat locations the runner uses
 * (`CATALOG_TO_RUNNER_LOC`: front legs in the arm slots, rear legs in the leg
 * slots; MegaMek 48fcb2f64 QuadMek.java:66-70,88-96 and 570-578).
 *
 * The expected tables below were recorded from the code before the two
 * presentation copies were folded into one owner, so this file proves the
 * consolidation left every output unchanged.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/armor-diagram/spec.md
 */
import { describe, expect, it } from '@jest/globals';

import type {
  ArmorPipState,
  CombatLocation,
  IUnitGameState,
  QuadPipLocation,
} from '@/types/gameplay';

import { projectRecordSheetLocations } from '@/components/gameplay/recordSheetLiveFacts';
import { applyLocationDestroyedToPips } from '@/hooks/replay/useHexMapStateFromEvents.pips';

/** Raw location string -> quad pip it destroys, or null when it maps to none. */
const QUAD_PIP_FOR_LOCATION: ReadonlyArray<
  readonly [string, QuadPipLocation | null]
> = [
  ['HD', 'head'],
  ['CT', 'centerTorso'],
  ['LT', null],
  ['RT', null],
  ['LA', 'frontLeftLeg'],
  ['RA', 'frontRightLeg'],
  ['LL', 'rearLeftLeg'],
  ['RL', 'rearRightLeg'],
  ['FLL', 'frontLeftLeg'],
  ['FRL', 'frontRightLeg'],
  ['RLL', 'rearLeftLeg'],
  ['RRL', 'rearRightLeg'],
  ['CL', null],
  ['head', 'head'],
  ['center_torso', 'centerTorso'],
  ['center_torso_rear', 'centerTorso'],
  ['CTR', 'centerTorso'],
  ['left_torso', null],
  ['right_torso_rear', null],
  ['left_arm', 'frontLeftLeg'],
  ['right_arm', 'frontRightLeg'],
  ['left_leg', 'rearLeftLeg'],
  ['right_leg', 'rearRightLeg'],
  ['front_left_leg', 'frontLeftLeg'],
  ['Front Right Leg', 'frontRightLeg'],
  ['rearLeftLeg', 'rearLeftLeg'],
  ['rear_right_leg', 'rearRightLeg'],
  ['center_leg', null],
  ['front', null],
  ['', null],
];

const QUAD_PIPS: readonly QuadPipLocation[] = [
  'head',
  'centerTorso',
  'frontLeftLeg',
  'frontRightLeg',
  'rearLeftLeg',
  'rearRightLeg',
];

function destroyedQuadPips(state: ArmorPipState | undefined): string[] {
  if (state === undefined) return [];
  expect(state.archetype).toBe('quad');
  if (state.archetype !== 'quad') return [];
  return QUAD_PIPS.filter((pip) => state.locations[pip] === 'destroyed');
}

describe('replay pips place quad legs on the runner slots', () => {
  it.each(QUAD_PIP_FOR_LOCATION)('%j -> %j', (raw, expected) => {
    const state = applyLocationDestroyedToPips(undefined, 'quad', raw);
    expect(destroyedQuadPips(state)).toEqual(
      expected === null ? [] : [expected],
    );
  });

  it('keeps biped pips on the biped locations', () => {
    const state = applyLocationDestroyedToPips(undefined, 'humanoid', 'LA');
    expect(state?.archetype).toBe('humanoid');
    if (state?.archetype === 'quad' || state === undefined) return;
    expect(state.locations.leftArm).toBe('destroyed');
  });
});

function sheetState(flags: Partial<IUnitGameState>): IUnitGameState {
  return {
    armor: {},
    structure: {},
    destroyedLocations: [],
    ...flags,
  } as unknown as IUnitGameState;
}

function sheetLabels(flags: Partial<IUnitGameState>): Record<string, string> {
  const maxima = { head: 9 };
  const projection = projectRecordSheetLocations(
    sheetState(flags),
    maxima,
    maxima,
  );
  expect(projection.status).toBe('available');
  if (projection.status !== 'available') return {};
  return Object.fromEntries(
    projection.rows.map((row) => [row.location, row.label]),
  );
}

const BIPED_LABELS: Readonly<Partial<Record<CombatLocation, string>>> = {
  head: 'Head',
  center_torso: 'Center Torso',
  left_torso: 'Left Torso',
  right_torso: 'Right Torso',
  left_arm: 'Left Arm',
  right_arm: 'Right Arm',
  left_leg: 'Left Leg',
  right_leg: 'Right Leg',
};

describe('record sheet labels quad legs on the runner slots', () => {
  it('labels a quad front legs on its arms and rear legs on its legs', () => {
    expect(sheetLabels({ isQuad: true })).toEqual({
      ...BIPED_LABELS,
      left_arm: 'Front Left Leg',
      right_arm: 'Front Right Leg',
      left_leg: 'Rear Left Leg',
      right_leg: 'Rear Right Leg',
    });
  });

  it('keeps biped and tripod labels', () => {
    expect(sheetLabels({})).toEqual(BIPED_LABELS);
    expect(sheetLabels({ isTripod: true })).toEqual({
      ...BIPED_LABELS,
      center_leg: 'Center Leg',
    });
  });
});
