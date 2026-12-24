/**
 * Spotting in a hosted match: the order travels from the battle screen's
 * action to the host, which spots only a target the unit can see, and leaves
 * the unit free to fire (MegaMek 48fcb2f64a1b, FiringDisplay.java:1871-1888,
 * TWGameManager.java:10434-10437).
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { hostedBattleIntent } from '@/lib/multiplayer/hostedBattleIntent';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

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

/** The first unit to shoot in a match of two teams, its player and an enemy. */
async function open() {
  battle = await CrewBattle.open({ authority: false, teams: true });
  await battle.untilPhase(GamePhase.WeaponAttack);
  const unitId = battle.activeUnitId!;
  const { units } = battle.state;
  const targetId = Object.keys(units).find(
    (id) => units[id].side !== units[unitId].side,
  )!;
  const order = toServerIntent(
    hostedBattleIntent('peer', { kind: 'RequestSpot', unitId, targetId }),
  );
  if (order?.kind !== 'RequestSpot') throw new Error('No hosted intent');
  return { order, unitId, targetId, player: battle.commander(unitId) };
}

it('spots for the team, and the unit then still fires', async () => {
  const { order, unitId, targetId, player } = await open();
  expect(refusals(await battle.order(player, order))).toEqual([]);
  expect(battle.state.units[unitId]).toMatchObject({
    isSpotting: true,
    spotTargetId: targetId,
  });
  expect(battle.activeUnitId).toBe(unitId);
  const session = Reflect.get(battle.host, 'session') as InteractiveSession;
  const { longRange, id } = [...session.getUnitWeapons(unitId)].sort(
    (a, b) => b.longRange - a.longRange,
  )[0];
  expect(longRange).toBeGreaterThan(8);
  const fire = {
    kind: 'Attack' as const,
    attackerId: unitId,
    targetId,
    weaponIds: [id],
  };
  expect(refusals(await battle.order(player, fire))).toEqual([]);
  const types = (await log()).map(({ type }) => type);
  expect(types.indexOf(GameEventType.SpottingDeclared)).toBeGreaterThan(-1);
  expect(types.lastIndexOf(GameEventType.AttackDeclared)).toBeGreaterThan(
    types.indexOf(GameEventType.SpottingDeclared),
  );
});

it('refuses a target behind woods, and tells the player why', async () => {
  const { order, player } = await open();
  const session = Reflect.get(battle.host, 'session') as InteractiveSession;
  const { hexes } = session.getGrid();
  for (const [key, hex] of hexes)
    if (Math.abs(hex.coord.r) <= 1)
      hexes.set(key, { ...hex, terrain: TerrainType.HeavyWoods });
  const warn = jest.spyOn(logger, 'warn');
  const before = await log();
  expect(refusals(await battle.order(player, order))).toHaveLength(1);
  expect(warn).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.objectContaining({ diagnostic: 'No line of sight to that target.' }),
  );
  expect(await log()).toEqual(before);
});
