/** Nobody outside a building strikes a unit inside it: not by order, in the
 * forecast, in an order an older save left open, nor by the computer. */
import type {
  IHexCoordinate,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import {
  legalPhysicalOptions,
  physicalOptionsByTarget,
} from '@/lib/battle-session/planning/physicalAttackOptions';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GameSide } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { shouldAIDodge } from '../aiPhysicalAttack';
import { place } from './catalogBattle';
import { expectReplay, of } from './catalogSupport.test-helpers';
import {
  closeQuarters,
  computerAttacks,
  type MeleeBattle,
  playerKick,
} from './meleeBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';

const at = ({ session }: MeleeBattle, id: string): IHexCoordinate =>
  session.getSession().currentState.units[id]!.position;

/** One building on the hexes of `ids`. */
function build(battle: MeleeBattle, ids: readonly string[], level = 2): void {
  const hexes = battle.session.getGrid().hexes as Map<
    string,
    { terrain: string }
  >;
  for (const key of ids.map((id) => coordToKey(at(battle, id))))
    hexes.set(key, {
      ...hexes.get(key)!,
      terrain: terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level,
          constructionFactor: 40,
          buildingId: 'depot',
        },
      ]),
    });
}

/** How each blow ended: the reason it was refused, or whether it hit. */
const outcomes = ({ session }: MeleeBattle) =>
  of<IPhysicalAttackResolvedPayload>(
    session.getSession().events,
    GameEventType.PhysicalAttackResolved,
  ).map(({ hit, location }) => (hit ? 'hit' : location));

const offered = ({ session }: MeleeBattle) =>
  legalPhysicalOptions(
    physicalOptionsByTarget(
      session.getSession(),
      new Map([
        ['attacker', 100],
        ['target', 100],
      ]),
      'attacker',
      session.getGrid(),
    ).target,
  ).map(({ attackType }) => attackType);

describe('a unit outside a building', () => {
  it.each([
    ["a 'Mech", ATLAS, 2],
    ["a 'Mech whose head stands out", ATLAS, 1],
    ['a platoon', PLATOON, 1],
  ])('cannot strike %s inside, and is told why', (_name, target, level) => {
    const battle = closeQuarters(ATLAS, target);
    expect(offered(battle)).toContain('kick');
    build(battle, ['target'], level);
    expect(offered(battle)).toEqual([]);
    battle.session.completePhysicalAttack('target');
    expect(playerKick(battle)).toEqual([]);
    expect(outcomes(battle)).toEqual(['TargetInsideBuilding']);
    expectReplay(battle);
  });

  it('does not land a blow that an older save left open', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    battle.session.completePhysicalAttack('target');
    expect(playerKick(battle)).toHaveLength(1);
    build(battle, ['target']);
    battle.load([6, 6, 3]);
    battle.session.advancePhase();
    expect(outcomes(battle)).toEqual(['TargetInsideBuilding']);
    expectReplay(battle);
  });

  it('strikes a unit next to the building', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    build(battle, ['attacker']);
    battle.session.completePhysicalAttack('target');
    expect(playerKick(battle)).toHaveLength(1);
    battle.load([6, 6, 3]);
    battle.session.advancePhase();
    expect(outcomes(battle)).toEqual(['hit']);
  });
});

it("lets a 'Mech in a one-story building stamp on the platoon beside it", () => {
  const battle = closeQuarters(ATLAS, PLATOON);
  place(battle.session, { attacker: at(battle, 'target') });
  build(battle, ['target'], 1);
  battle.session.completePhysicalAttack('target');
  expect(playerKick(battle)).toHaveLength(1);
  battle.load([6, 6, 3]);
  battle.session.advancePhase();
  expect(outcomes(battle)).toEqual(['hit']);
});

describe('the computer, in a battle and in the simulator', () => {
  const choices = (battle: MeleeBattle) => {
    const { choice, simulated } = computerAttacks(
      battle,
      battle.session.getGrid(),
    );
    return [choice, ...simulated].filter(Boolean).length;
  };

  it('does not choose a blow at a unit inside', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    expect(choices(battle)).toBeGreaterThanOrEqual(2);
    build(battle, ['target']);
    expect(choices(battle)).toBe(0);
  });

  it('chooses one from inside the same building', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    build(battle, ['attacker', 'target']);
    expect(choices(battle)).toBeGreaterThanOrEqual(2);
  });

  it('plays its melee turn without one', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    build(battle, ['target']);
    battle.session.runAITurn(GameSide.Player);
    battle.session.advancePhase();
    expect(
      of<IPhysicalAttackResolvedPayload>(
        battle.session.getSession().events,
        GameEventType.PhysicalAttackResolved,
      ).filter(({ attackerId }) => attackerId === 'attacker'),
    ).toEqual([]);
  });

  // It dodges when it may be struck and has no attack of its own.
  it.each([
    ['dodges in the open', [], true],
    ['does not dodge blows that cannot reach it', ['target'], false],
    ['dodges what shares its building', ['attacker', 'target'], true],
  ])('%s', (_name, inside, dodges) => {
    const battle = closeQuarters(ATLAS, ATLAS, {
      abilities: { target: ['dodge_maneuver'] },
    });
    build(battle, inside);
    const session = battle.session.getSession();
    expect(
      shouldAIDodge(
        {
          session,
          unit: session.currentState.units.target!,
          enemies: [],
          botPlayer: new BotPlayer(new SeededRandom(1)),
          weaponsByUnit: new Map(),
          gunneryByUnit: new Map(),
          pilotingByUnit: new Map(),
          grid: battle.session.getGrid(),
        },
        null,
      ),
    ).toBe(dodges);
  });
});
