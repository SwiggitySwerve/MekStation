/**
 * What counts as in the water: a unit on ice stands above it, one that hovers
 * floats on it, and one whose top is below the surface is under it (MegaMek
 * 48fcb2f64 LosEffects.java:761-782, Mek.java:2422-2427,
 * TWGameManager.java:8864-8912, Compute.java:1391-1465).
 */
import type {
  IAttackInvalidPayload,
  IPhysicalAttackResolvedPayload,
  ITerrainFeature,
} from '@/types/gameplay';

import { weaponOptions } from '@/lib/battle-session/soloBattleWeaponForecast';
import { createWeaponPlanningLegalityCheck } from '@/simulation/ai/AttackAIWeaponSelection';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, TerrainType } from '@/types/gameplay';
import { unitsInBlast } from '@/utils/gameplay/artillery/blastDamage';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { unitWaterDepth } from '@/utils/gameplay/unitInWater';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { flood } from './flood';
import { duel, strike } from './meleeBattle';
import { runPhysicalAttackForUnit } from './runPhysicalAttackForUnit';
import { hasFallen } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Its short-range torpedoes are in the legs, the long-range ones above. */
const HATAMOTO = 'battlemechs/5-civil-war/standard/Hatamoto-Kaeru HTM-35X';
const HOVER = 'vehicles/Saracen Medium Hover Tank';
const TANK = 'vehicles/Manticore Heavy Tank';
const SUBMARINE = 'vehicles/Neptune Submarine (LRT)';

const water = (level: number): ITerrainFeature => ({
  type: TerrainType.Water,
  level,
});
const ICE: ITerrainFeature = { type: TerrainType.Ice, level: 1 };
const BRIDGE: ITerrainFeature = { type: TerrainType.Bridge, level: 1 };

type Side = 'attacker' | 'target';

/** Put this terrain under a unit. */
function under(
  { session }: Pick<ICatalogBattle, 'session'>,
  id: Side,
  features: readonly ITerrainFeature[],
): void {
  const { hexes } = session.getGrid();
  const key = coordToKey(session.getSession().currentState.units[id].position);
  const terrain = JSON.stringify(features);
  hexes.set(key, { ...hexes.get(key)!, terrain });
}

/** Two units three hexes apart, in depth 1 as far as the eye can see. */
const afloat = (attacker: string, target: string): ICatalogBattle =>
  flood(catalogBattle(attacker, 3, target));

it.each([
  ["a 'Mech on the bottom", ATLAS, [water(2)], 2],
  ["a 'Mech on ice", ATLAS, [water(2), ICE], 0],
  ["a 'Mech on a bridge", ATLAS, [water(2), BRIDGE], 0],
  ['a hovercraft', HOVER, [water(2)], 0],
  ['a submarine', SUBMARINE, [water(2)], 0],
  ['a tank on the bottom', TANK, [water(1)], 1],
])('%s', (_what, unit, terrain, depth) => {
  const battle = catalogBattle(unit, 3);
  under(battle, 'attacker', terrain);
  const { attacker } = battle.session.getSession().currentState.units;
  expect(unitWaterDepth(battle.session.getGrid(), attacker)).toBe(depth);
});

describe.each([
  ['in the water', [water(1)], 10],
  ['on ice over it', [water(1), ICE], 20],
])('an Atlas %s kicks', (_where, terrain, damage) => {
  it('in the live battle', () => {
    const battle = duel(ATLAS);
    under(battle, 'attacker', terrain);
    under(battle, 'target', terrain);
    const { resolved } = strike(battle, 'kick', [6, 6], 'rightLeg');
    expect(resolved).toMatchObject({ hit: true, damage });
  });

  it('in the simulator', () => {
    const battle = duel(ATLAS);
    under(battle, 'attacker', terrain);
    under(battle, 'target', terrain);
    const { session, attacker } = battle;
    const { id, currentState } = session.getSession();
    const events: Parameters<typeof runPhysicalAttackForUnit>[0]['events'] = [];
    runPhysicalAttackForUnit({
      currentState,
      unitId: attacker.id,
      botPlayer: new BotPlayer(new SeededRandom(1)),
      events,
      gameId: id,
      random: new SeededRandom(1),
      d6Roller: () => 6,
      grid: session.getGrid(),
    });
    const resolved = events.find(
      ({ type }) => type === GameEventType.PhysicalAttackResolved,
    )?.payload as IPhysicalAttackResolvedPayload;
    expect(resolved).toMatchObject({ attackType: 'kick', damage });
  });
});

describe('a torpedo', () => {
  /** Fire a torpedo over three hexes of water, forecast first. */
  function launch(
    shooter: string,
    target: string,
    places: Partial<Record<Side, readonly ITerrainFeature[]>> = {},
  ) {
    const battle = afloat(shooter, target);
    for (const [id, terrain] of Object.entries(places))
      under(battle, id as Side, terrain);
    const weapons = battle.session.getUnitWeapons('attacker');
    const launcher = weapons.find((w) => w.isTorpedo)!;
    const forecast = weaponOptions(
      battle.session.getSession(),
      battle.session.getGrid(),
      { id: 'attacker', weapons: battle.attacker.weapons },
      'target',
    ).find((option) => option.id === launcher.id)!;
    const { units } = battle.session.getSession().currentState;
    const computer = createWeaponPlanningLegalityCheck(
      toAIUnitState(units.attacker, weapons, 4),
      toAIUnitState(units.target, battle.target.weapons, 4),
      { grid: battle.session.getGrid() },
    )(launcher);
    const { events } = battle.fire([launcher.id], [6, 6, 6, 6]);
    const refusal = events.find(
      ({ type }) => type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    return {
      available: forecast.available,
      computer,
      refused: refusal?.details,
    };
  }

  const FIRES = { available: true, computer: true, refused: undefined };
  const REFUSED = {
    available: false,
    computer: false,
    refused: 'Weapon can only fire underwater.',
  };

  const MISSED = { ...REFUSED, refused: 'Weapon underwater, but not target.' };

  it.each([
    ["reaches a 'Mech standing in the water", HATAMOTO, ATLAS, {}, FIRES],
    [
      'reaches a submarine from the bottom',
      HATAMOTO,
      SUBMARINE,
      { attacker: [water(2)] },
      FIRES,
    ],
    ['leaves a submarine', SUBMARINE, ATLAS, {}, FIRES],
    [
      'leaves a submarine under a bridge',
      SUBMARINE,
      ATLAS,
      { attacker: [water(1), BRIDGE] },
      FIRES,
    ],
    ['passes under a hovercraft', HATAMOTO, HOVER, {}, MISSED],
    [
      "does not reach a 'Mech on the ice",
      HATAMOTO,
      ATLAS,
      { target: [water(1), ICE] },
      MISSED,
    ],
    [
      "does not leave a 'Mech on the ice",
      HATAMOTO,
      ATLAS,
      { attacker: [water(1), ICE] },
      REFUSED,
    ],
  ])('%s', (_what, shooter, target, places, outcome) => {
    expect(launch(shooter, target, places)).toEqual(outcome);
  });
});

describe('a shot from the water at a unit in depth 1', () => {
  const COVERED = 'Target underwater, but not weapon.';
  const shoot = (target: string, prone = false) => {
    const battle = afloat(ATLAS, target);
    if (prone) hasFallen(battle.session, 'target');
    const laser = battle.attacker.weapons.find((w) => /laser/i.test(w.name))!;
    const { events } = battle.fire([laser.id], [6, 6]);
    return (
      events.find(({ type }) => type === GameEventType.AttackInvalid)
        ?.payload as IAttackInvalidPayload | undefined
    )?.details;
  };

  it.each([
    ["finds a standing 'Mech", ATLAS, false, undefined],
    ["misses a prone 'Mech under the surface", ATLAS, true, COVERED],
    ['misses a sealed tank under the surface', TANK, false, COVERED],
    ['finds a hovercraft', HOVER, false, undefined],
  ])('%s', (_what, target, prone, refused) => {
    expect(shoot(target, prone)).toBe(refused);
  });
});

it.each([
  ['in full on the ice', [water(3), ICE], 20],
  ['by half three levels down', [water(3)], 10],
])('a blast on the surface strikes a unit %s', (_what, terrain, damage) => {
  const battle = catalogBattle(ATLAS, 3);
  under(battle, 'target', terrain);
  const { units } = battle.session.getSession().currentState;
  const struck = unitsInBlast(
    units,
    { damage: 20, falloff: 10 },
    units.target.position,
    battle.session.getGrid(),
  );
  expect(struck).toContainEqual({ unitId: 'target', damage });
});
