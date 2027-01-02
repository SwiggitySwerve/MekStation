import type { IHexGrid, IUnitGameState } from '@/types/gameplay';
/**
 * The mark of a rampart changes no rule: every rule reads a hex with it as the
 * same hex without it, whether it stands for clear ground, as the generator
 * lays it, or beside what the battle adds: fire, smoke, mud, rough ground.
 */

import { makeGrid } from '@/engine/__tests__/attackSessionFixtures';
import {
  TERRAIN_PROPERTIES,
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { IAerospaceCombatState } from '../aerospace/state';

import { breaksGear, landingTarget } from '../aerospace/landing';
import { isClear } from '../aerospace/runway';
import {
  applyBattlefieldWreckTerrainToGrid,
  TAC_OPS_BATTLE_WRECK_OPTIONAL_RULE_KEY,
} from '../battlefieldWreckTerrain';
import { change } from '../hexFire';
import { START_FIRES } from '../hexFireId';
import { hexTargetKinds } from '../hexTarget';
import { isPlatoonInOpen } from '../infantry/platoonDamage';
import { getTerrainHeight } from '../lineOfSight.terrain';
import { clearHexNearest } from '../objectives/clearHex';
import {
  isLegalBattleMechDisplacement,
  isLegalBreakGrappleDestination,
} from '../physicalAttacks/displacementValidationCore';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '../terrainEncoding';
import { trenchCoverModifier } from '../toHit/targetCoverDefense';
import { type IFlight, sideslipCrash } from '../vehicleAirborneCrash';
import { grounds, reading } from './terrainReading.test-helpers';

const RAMPART: ITerrainFeature = { type: TerrainType.Rampart, level: 1 };
const CLEAR: ITerrainFeature = { type: TerrainType.Clear, level: 0 };
const HERE = { q: 0, r: 0 };

const gridOf = (features: readonly ITerrainFeature[]): IHexGrid =>
  makeGrid(4, [
    { coord: HERE, terrain: terrainStringFromFeatures(features) },
    // Nowhere else is clear, so the nearest clear hex says what this one is.
    ...[
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
      [1, -1],
    ].map(([q, r]) => ({ coord: { q: q!, r: r! }, terrain: 'rough' })),
  ]);

/** What a WiGE that slides into the hex comes to. */
function slide(grid: IHexGrid, motionType: GroundMotionType) {
  const flight = {
    grid,
    tonnage: 20,
    fusionEngine: true,
    report: () => {},
    strike: (struck) => struck,
  } as Partial<IFlight> as IFlight;
  const struck = {
    unit: { id: 'flyer', position: HERE },
    vehicle: { motionType, altitude: 1, structure: {}, destroyed: false },
  } as unknown as Parameters<typeof sideslipCrash>[1];
  return sideslipCrash(flight, struck, 3, 'front' as never).vehicle.destroyed;
}

const aircraft = {
  baseSafeThrust: 6,
  currentVelocity: 2,
  armorByArc: { nose: 10 },
  avionicsHits: 0,
} as unknown as IAerospaceCombatState;
const pilot = {
  id: 'plane',
  position: HERE,
  facing: 0,
  piloting: 5,
} as unknown as IUnitGameState;

/** The readers that ask what a hex is, beside those of `reading`. */
function asked(features: readonly ITerrainFeature[]) {
  const grid = gridOf(features);
  const read = terrainFeaturesFromString(terrainStringFromFeatures(features));
  const types = read.map(({ type }) => type);
  return {
    clearHex: clearHexNearest(grid, HERE, new Set()),
    sideslip: [GroundMotionType.WIGE, GroundMotionType.VTOL].map((motion) =>
      slide(grid, motion),
    ),
    runway: isClear(read),
    landing: [true, false].map((vertical) => [
      landingTarget(pilot, aircraft, HERE, vertical, grid),
      breaksGear(pilot, aircraft, HERE, vertical, grid),
    ]),
    inOpen: [[], ['urban_guerrilla']].map((abilities) =>
      isPlatoonInOpen({ terrainTypes: types, abilities }),
    ),
    dugIn: trenchCoverModifier(
      { combatStateKind: 'platoon', terrainFeatures: read },
      'medium-laser',
      undefined,
    ),
    height: Math.max(
      0,
      ...read.map((each) =>
        getTerrainHeight(each, TERRAIN_PROPERTIES[each.type]),
      ),
    ),
    targets: hexTargetKinds(grid.hexes.get('0,0'), [START_FIRES]),
    shoved: [isLegalBattleMechDisplacement, isLegalBreakGrappleDestination].map(
      (legal) => legal(grid, 'unit', { q: 1, r: 0 }, HERE),
    ),
  };
}

/** `reading` without the name of the main terrain, here and in the cover. */
const rules = (features: readonly ITerrainFeature[]) => {
  const { main: _name, cover, ...rest } = reading(features);
  return { ...rest, cover: { ...cover, terrain: '' }, ...asked(features) };
};

it('is clear ground for every rule, whatever a rampart raised there', () => {
  expect(rules([RAMPART])).toEqual(rules([CLEAR]));
  expect(asked([RAMPART]).clearHex).toEqual(HERE);
});

it.each(grounds.filter(([name]) => !name.startsWith('clear')))(
  'leaves every rule as it is on %s',
  (_name, ground) => {
    const plain = { ...reading(ground), ...asked(ground) };
    for (const features of [
      [...ground, RAMPART],
      [RAMPART, ...ground],
    ])
      expect({ ...reading(features), ...asked(features) }).toEqual(plain);
  },
);

it('sees a difference when the ground does differ', () => {
  for (const type of [TerrainType.Rough, TerrainType.Trench])
    expect(rules([{ type, level: 1 }])).not.toEqual(rules([CLEAR]));
});

it('stays in its hex when fire, smoke, mud or a wreck come and go', () => {
  const stamp = (features: readonly ITerrainFeature[]) =>
    terrainStringFromFeatures(features);
  const hex = gridOf([RAMPART]).hexes.get('0,0')!;
  for (const type of [
    TerrainType.Fire,
    TerrainType.Smoke,
    TerrainType.Mud,
    TerrainType.Snow,
  ]) {
    const { terrain } = change(hex, [RAMPART, { type, level: 1 }], 'fire');
    const both = terrainFeaturesFromString(terrain);
    expect(both).toEqual([RAMPART, { type, level: 1 }]);
    // And alone again it is the plain mark that the opening records.
    expect(stamp(both.filter((each) => each.type !== type))).toBe('rampart');
  }
  const grid = gridOf([RAMPART]);
  expect(
    applyBattlefieldWreckTerrainToGrid(
      grid,
      { unitId: 'wreck', position: HERE, weightTons: 50 },
      [TAC_OPS_BATTLE_WRECK_OPTIONAL_RULE_KEY],
    ),
  ).toMatchObject({ changed: true });
  expect(terrainFeaturesFromString(grid.hexes.get('0,0')!.terrain)).toEqual([
    RAMPART,
    { type: TerrainType.Rough, level: 1 },
  ]);
});
