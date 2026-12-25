/**
 * Hosted orders to punch with both arms, to pick up a club and to lay and set off demolition charges:
 * the server decides whether the unit may, and the stored battle keeps them.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { UnitOrder } from '@/types/gameplay';

import { recordEvent } from '@/engine/__tests__/recordEvent';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import {
  createMovementDeclaredEvent,
  createTerrainChangedEvent,
} from '@/utils/gameplay/gameEvents';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const SAPPERS = 'infantry:foot-platoon-fwlm-sappers-2315+';

const realFetch = global.fetch;
let battle: CrewBattle;

beforeEach(() => {
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
});

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

const log = () => battle.store.getEvents(CREW_MATCH);
const engine = () => Reflect.get(battle.host, 'session') as InteractiveSession;
const guest = () => battle.state.units['unit-guest'];

/** Change the ground `unit-guest` stands on. */
function ground(terrain: string): void {
  const hex = guest().position;
  const { hexes } = engine().getGrid();
  const key = coordToKey(hex);
  hexes.set(key, { ...hexes.get(key)!, terrain });
  recordEvent(engine(), ({ id, currentState: { turn, phase } }, sequence) =>
    createTerrainChangedEvent(id, sequence, turn, phase, {
      hex,
      terrain,
      reason: 'weapons_fire',
    }),
  );
}

/** `unit-guest` stands right before the enemy `unit-host`. */
async function besideHost(): Promise<void> {
  battle = await CrewBattle.open({ authority: false, teams: true });
  await battle.untilPhase(GamePhase.WeaponAttack);
  // Melee turns need an enemy next door.
  const { position, facing } = battle.state.units['unit-host'];
  recordEvent(engine(), ({ id, currentState: { turn } }, sequence) =>
    createMovementDeclaredEvent(
      id,
      sequence,
      turn,
      'unit-guest',
      guest().position,
      hexNeighbor(position, facing),
      guest().facing,
      MovementType.Walk,
      1,
      0,
    ),
  );
}

it('punches with both arms in one order', async () => {
  await besideHost();
  await battle.untilPhase(GamePhase.PhysicalAttack);
  await battle.untilActive('unit-host');
  const punch = {
    kind: 'Physical',
    attackerId: 'unit-host',
    targetId: 'unit-guest',
    attackType: 'punch',
    limb: 'bothArms',
  } as const;
  expect(refusals(await battle.order('guest', punch))).toHaveLength(1);
  expect(refusals(await battle.order('host', punch))).toEqual([]);
  expect(
    (await log())
      .filter(({ type }) => type === GameEventType.PhysicalAttackDeclared)
      .map(({ payload }) => payload),
  ).toMatchObject([{ limb: 'leftArm' }, { limb: 'rightArm' }]);
});

it('arms a unit with the tree of its own woods, for its commander only', async () => {
  await besideHost();
  const club = {
    kind: 'Physical',
    attackerId: 'unit-guest',
    targetId: 'unit-guest',
    attackType: 'find-club',
  } as const;
  await battle.untilPhase(GamePhase.PhysicalAttack);
  await battle.untilActive('unit-guest');
  // Open ground holds no club.
  expect(refusals(await battle.order('guest', club))).toHaveLength(1);

  ground(TerrainType.LightWoods);
  expect(refusals(await battle.order('host', club))).toHaveLength(1);
  expect(refusals(await battle.order('guest', club))).toEqual([]);
  await battle.nextPhase('host');
  expect(guest().carriedClub).toBe('tree');
});

it('lays charges, sets them and brings the building down', async () => {
  battle = await CrewBattle.open({
    authority: false,
    unitRefs: { 'unit-guest': SAPPERS },
  });
  // Each phase comes a while after the last, inside the server's rate limit.
  let clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  const nextOrders = async (): Promise<void> => {
    do {
      clock += 10_000;
      // The winner of the initiative says who moves first.
      if (pendingInitiativeWinner(engine().getSession()))
        await battle.order('host', {
          kind: 'AdvancePhase',
          firstMover: GameSide.Player,
        });
      else await battle.nextPhase('host');
    } while (battle.state.phase !== GamePhase.WeaponAttack);
    await battle.untilActive('unit-guest');
  };
  const order = async (playerId: string, unitOrder: UnitOrder) =>
    refusals(
      await battle.order(playerId, {
        kind: 'UnitOrder',
        unitId: 'unit-guest',
        order: unitOrder,
      }),
    );
  await nextOrders();
  expect(await order('guest', 'lay-charges')).toHaveLength(1);

  ground(
    terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'depot',
        constructionFactor: 15,
      },
    ]),
  );
  expect(await order('ally', 'lay-charges')).toHaveLength(1);
  expect(await order('guest', 'lay-charges')).toEqual([]);
  await nextOrders();
  const { length } = await log();
  expect(await order('guest', 'set-charges')).toEqual([]);
  // Setting it was the platoon's work for this turn.
  await nextOrders();
  expect(await order('guest', 'detonate-charges')).toEqual([]);
  await nextOrders();
  // 14 troopers for one turn do 16.
  expect(
    (await log())
      .slice(length)
      .filter(({ type }) => type === GameEventType.HexAttackResolved),
  ).toMatchObject([{ phase: GamePhase.End, payload: { damage: 16 } }]);
  expect(
    battle.state.terrainOverrides?.[coordToKey(guest().position)]?.terrain,
  ).not.toContain(TerrainType.Building);
});
