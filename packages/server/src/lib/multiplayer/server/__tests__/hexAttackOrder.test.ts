/**
 * The hosted order to shoot at woods: it travels from the battle screen's
 * action to the host, which decides whether the unit may.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IWeapon } from '@/simulation/ai/types';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { hostedBattleIntent } from '@/lib/multiplayer/hostedBattleIntent';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import orca from '../../../../../../../public/data/units/battlemechs/6-dark-age/standard/Orca OC-1X.json';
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
});

/** `unit-guest` is active and light woods stand next to it. */
async function open() {
  battle = await CrewBattle.open({ authority: false });
  await battle.untilPhase(GamePhase.WeaponAttack);
  await battle.untilActive('unit-guest');
  const session = Reflect.get(battle.host, 'session') as InteractiveSession;
  const { position } = battle.state.units['unit-guest'];
  const hex = { q: position.q + 1, r: position.r };
  const { hexes } = session.getGrid();
  hexes.set(coordToKey(hex), {
    ...hexes.get(coordToKey(hex))!,
    terrain: TerrainType.LightWoods,
  });
  // The Atlas carries rear weapons; the order names what the preview offers.
  const weaponIds = previewHexAttack({
    session: session.getSession(),
    grid: session.getGrid(),
    attackerId: 'unit-guest',
    hex,
    targetKind: 'woods',
    unitWeapons: (
      Reflect.get(session, 'weaponsByUnit') as Map<string, readonly IWeapon[]>
    ).get('unit-guest')!,
  })
    .weapons.filter(({ shot }) => shot)
    .map(({ weaponId }) => weaponId);
  const payload = toServerIntent(
    hostedBattleIntent('peer', {
      kind: 'HexAttack',
      attackerId: 'unit-guest',
      hex,
      targetKind: 'woods',
      weaponIds,
    }),
  );
  if (payload?.kind !== 'HexAttack') throw new Error('No hosted intent');
  return { payload, hex };
}

const log = () => battle.store.getEvents(CREW_MATCH);

it('resolves the fire of the owner at the woods', async () => {
  const { payload, hex } = await open();
  expect(refusals(await battle.order('guest', payload))).toEqual([]);
  await battle.nextPhase('host');
  const events = await log();
  expect(
    events.filter(({ type }) => type === GameEventType.HexAttackResolved)
      .length,
  ).toBeGreaterThan(0);
  expect(
    events.find(({ type }) => type === GameEventType.TerrainChanged)?.payload,
  ).toMatchObject({ hex, reason: 'weapons_fire' });
});

it('carries a kick at a building to the melee phase', async () => {
  const { payload } = await open();
  const session = Reflect.get(battle.host, 'session') as InteractiveSession;
  const { position, facing } = battle.state.units['unit-guest'];
  const hex = hexNeighbor(position, facing);
  const { hexes } = session.getGrid();
  hexes.set(coordToKey(hex), {
    ...hexes.get(coordToKey(hex))!,
    elevation: hexes.get(coordToKey(position))!.elevation,
    terrain: terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'depot',
        constructionFactor: 40,
      },
    ]),
  });
  const kick = {
    ...payload,
    hex,
    targetKind: 'building' as const,
    weaponIds: ['strike:kick:rightLeg'],
  };
  expect(refusals(await battle.order('guest', kick))).toEqual([]);
  await battle.nextPhase('host');
  await battle.nextPhase('host');
  // A 100-ton Atlas kicks for 20.
  expect(
    (await log()).find(({ type }) => type === GameEventType.HexAttackResolved),
  ).toMatchObject({
    phase: GamePhase.PhysicalAttack,
    payload: { weaponName: 'Kick (Right Leg)', damage: 20 },
  });
});

it('refuses another player, and a building that is not there', async () => {
  const { payload } = await open();
  const before = await log();
  expect(refusals(await battle.order('ally', payload))).toHaveLength(1);
  expect(
    refusals(
      await battle.order('guest', { ...payload, targetKind: 'building' }),
    ),
  ).toHaveLength(1);
  expect(await log()).toEqual(before);
});

it('lands the artillery of the owner', async () => {
  battle = await CrewBattle.open({
    authority: false,
    unitRefs: { 'unit-guest': orca.id },
  });
  await battle.untilPhase(GamePhase.WeaponAttack);
  await battle.untilActive('unit-guest');
  const session = Reflect.get(battle.host, 'session') as InteractiveSession;
  const unitWeapons = (
    Reflect.get(session, 'weaponsByUnit') as Map<string, readonly IWeapon[]>
  ).get('unit-guest')!;
  // The cannons sit in any arc: the first hex one of them can reach will do.
  const found = [...session.getGrid().hexes.values()].flatMap(({ coord }) => {
    const shot = previewHexAttack({
      session: session.getSession(),
      grid: session.getGrid(),
      attackerId: 'unit-guest',
      hex: coord,
      targetKind: 'artillery',
      unitWeapons,
    }).weapons.find((weapon) => weapon.shot);
    return shot ? [{ hex: coord, weaponIds: [shot.weaponId] }] : [];
  })[0];
  const order = toServerIntent(
    hostedBattleIntent('peer', {
      kind: 'HexAttack',
      attackerId: 'unit-guest',
      targetKind: 'artillery',
      ...found,
    }),
  )!;
  expect(refusals(await battle.order('guest', order))).toEqual([]);
  // The same gun does not fire twice.
  expect(refusals(await battle.order('guest', order))).toHaveLength(1);
  await battle.nextPhase('host');
  expect(
    (await log()).find(({ type }) => type === GameEventType.HexAttackResolved)
      ?.payload,
  ).toMatchObject({ targetKind: 'artillery', hex: found.hex });
});
