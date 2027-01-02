/**
 * Whole computer battles on maps with ramparts: with the marks and without
 * them, on the same ground and the same dice, they go move for move alike.
 */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { gameUnit } from '@/__tests__/helpers/roster';
import {
  Facing,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TRIAL_SITES } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';
import { TAC_OPS_BATTLE_WRECK_OPTIONAL_RULE_KEY } from '@/utils/gameplay/battlefieldWreckTerrain';
import { readBattleDeployment } from '@/utils/gameplay/deployPlacement';
import { makeInfantryUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';

const isRampart = ({ type }: { type: TerrainType }) =>
  type === TerrainType.Rampart;

const MECH = {
  armor: {
    head: 9,
    center_torso: 31,
    left_torso: 22,
    right_torso: 22,
    left_arm: 17,
    right_arm: 17,
    left_leg: 21,
    right_leg: 21,
  },
  structure: {
    head: 3,
    center_torso: 21,
    left_torso: 14,
    right_torso: 14,
    left_arm: 11,
    right_arm: 11,
    left_leg: 14,
    right_leg: 14,
  },
  walkMP: 4,
  runMP: 6,
};
const PLATOON = {
  armor: {},
  structure: {},
  walkMP: 1,
  runMP: 1,
  unitType: UnitType.INFANTRY,
  infantryInit: makeInfantryUnit(),
};
const gun = (id: string, name: string, longRange: number, damage: number) => ({
  id,
  name,
  shortRange: Math.ceil(longRange / 3),
  mediumRange: Math.ceil((2 * longRange) / 3),
  longRange,
  damage,
  heat: damage === 1 ? 0 : 3,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
});

/** Where the south's three units start: a generated bank lies nearer the front. */
const STARTS = ['-2,5', '-1,5', '0,5'];

/** The ground of a map with ramparts and one more under each south unit, with the marks and without. */
function mapOf(
  landform: 'hills' | 'valley',
  water: 'none' | 'river',
  seed: number,
) {
  const made = generateBattlefield({
    site: TRIAL_SITES[landform]![water]!,
    seed,
    radius: 8,
    works: { kind: 'ramparts_and_trenches', holder: 'south' },
  });
  if (!made.ok || made.battlefield.worksDropped)
    throw new Error(`no ramparts on ${landform} ${seed}`);
  const hexes = made.battlefield.hexes.map((hex) =>
    STARTS.includes(coordToKey(hex.coordinate))
      ? {
          ...hex,
          elevation: hex.elevation + 1,
          features: [{ type: TerrainType.Rampart, level: 1 }],
        }
      : hex,
  );
  return {
    hexes,
    bare: hexes.map((hex) =>
      hex.features.some(isRampart)
        ? { ...hex, features: [{ type: TerrainType.Clear, level: 0 }] }
        : hex,
    ),
  };
}

/** Two 'Mechs and a platoon a side; the south's start on banks. */
function fight(
  hexes: ReturnType<typeof mapOf>['hexes'],
  sequencedTurns: boolean,
): readonly IGameEvent[] {
  const places = [
    ...['mech-1', 'platoon-1', 'mech-2'].map(
      (id) => [id, GameSide.Player] as const,
    ),
    ...['mech-3', 'platoon-2', 'mech-4'].map(
      (id) => [id, GameSide.Opponent] as const,
    ),
  ];
  const units = places.map(
    ([id, side]): IAdaptedUnit => ({
      id,
      side,
      heat: 0,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
      destroyedLocations: [],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
      lockState: LockState.Pending,
      jumpMP: 0,
      ...(id.startsWith('mech') ? MECH : PLATOON),
      position: { q: 0, r: 0 },
      facing: side === GameSide.Player ? Facing.North : Facing.South,
      weapons: id.startsWith('mech')
        ? [
            gun(`${id}-a`, 'Medium Laser', 9, 5),
            gun(`${id}-b`, 'Flamer', 3, 2),
            gun(`${id}-c`, 'Large Laser', 15, 8),
          ]
        : [{ ...gun(`${id}-a`, 'Auto-Rifle', 3, 1), location: 'TROOPERS' }],
    }),
  );
  return new GameEngine({
    seed: 5,
    turnLimit: 10,
    mapRadius: 8,
    grid: createGridFromHexTerrain(8, hexes),
    sequencedTurns,
    optionalRules: [START_FIRES, TAC_OPS_BATTLE_WRECK_OPTIONAL_RULE_KEY],
  }).runToCompletion(
    units.filter(({ side }) => side === GameSide.Player),
    units.filter(({ side }) => side === GameSide.Opponent),
    places.map(([id, side]) => gameUnit(id, side)),
  ).events;
}

/**
 * The events as text, without the clock and with the names of clear ground and
 * of the mark taken out of every terrain: nothing else may differ.
 */
function unmarked(events: readonly IGameEvent[]): string[] {
  const ids = new Map<string, number>();
  const ground = (features: readonly { type: TerrainType }[]) =>
    features.filter(
      (each) => !isRampart(each) && each.type !== TerrainType.Clear,
    );
  return events.map((event) =>
    JSON.stringify(event, (key, value) => {
      if (key === 'timestamp' || key === 'createdAt') return 0;
      if (key === 'features') return ground(value);
      if (key === 'terrain' || key === 'previousTerrain')
        return ground(terrainFeaturesFromString(value));
      if (key === 'terrainEntered' && value === 'rampart') return 'clear';
      return value;
    }).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => {
      if (!ids.has(id)) ids.set(id, ids.size);
      return `id-${ids.get(id)}`;
    }),
  );
}

describe.each([
  ['hills', 'none', 2],
  ['valley', 'river', 1],
] as const)('on %s with %s, map %i', (landform, water, map) => {
  it.each([true, false])(
    'the mark changes no event of a battle (alternating turns: %s)',
    (sequencedTurns) => {
      const { hexes, bare } = mapOf(landform, water, map);
      const marked = fight(hexes, sequencedTurns);
      const plain = fight(bare, sequencedTurns);
      // The trenches of both already ask for version 5.
      expect(unmarked(marked)).toEqual(unmarked(plain));
      expect(JSON.stringify(plain)).not.toContain('rampart');
      // A whole battle, and the south's units are in it on their banks.
      const opening = marked.find(
        ({ type }) => type === GameEventType.GameCreated,
      )!.payload as IGameCreatedPayload;
      const starts = readBattleDeployment(opening).placements;
      expect(
        starts.slice(0, 3).map(({ position }) => coordToKey(position)),
      ).toEqual(STARTS);
      expect(marked.length).toBeGreaterThan(200);
    },
  );
});
