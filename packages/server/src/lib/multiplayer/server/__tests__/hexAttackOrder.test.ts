/**
 * The hosted order to shoot at woods: it travels from the battle screen's
 * action to the host, which decides whether the unit may.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IWeapon } from '@/simulation/ai/types';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { hostedBattleIntent } from '@/lib/multiplayer/hostedBattleIntent';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  Facing,
  GameEventType,
  GamePhase,
  TerrainType,
} from '@/types/gameplay';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import sylph from '../../../../../../../public/data/units/battlearmor/Sylph Battle Armor (Sqd4).json';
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

/** The hex next to where `unit-guest` stands when the woods are fired on. */
const WOODS = { q: 0, r: 5 };
/** The hex in front of it. */
const DEPOT = hexNeighbor({ q: -1, r: 5 }, Facing.North);

/** `unit-guest` is active, between light woods and a depot in front of it. */
async function open() {
  battle = await CrewBattle.open({
    terrain: ({ hexes }) => {
      hexes.set(coordToKey(WOODS), {
        ...hexes.get(coordToKey(WOODS))!,
        terrain: TerrainType.LightWoods,
      });
      hexes.set(coordToKey(DEPOT), {
        ...hexes.get(coordToKey(DEPOT))!,
        elevation: hexes.get(coordToKey({ q: -1, r: 5 }))!.elevation,
        terrain: terrainStringFromFeatures([
          {
            type: TerrainType.Building,
            level: 1,
            buildingId: 'depot',
            constructionFactor: 40,
          },
        ]),
      });
    },
  });
  await battle.untilPhase(GamePhase.WeaponAttack);
  await battle.untilActive('unit-guest');
  const session = Reflect.get(battle.host, 'session') as InteractiveSession;
  const { position } = battle.state.units['unit-guest'];
  const hex = { q: position.q + 1, r: position.r };
  expect(hex).toEqual(WOODS);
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
  const { position, facing } = battle.state.units['unit-guest'];
  const hex = hexNeighbor(position, facing);
  expect(hex).toEqual(DEPOT);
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

it('refuses another player, a building that is not there and a mark for an ordinary round', async () => {
  const { payload } = await open();
  const before = await log();
  expect(refusals(await battle.order('ally', payload))).toHaveLength(1);
  expect(
    refusals(
      await battle.order('guest', { ...payload, targetKind: 'building' }),
    ),
  ).toHaveLength(1);
  const marked = toServerIntent(
    hostedBattleIntent('peer', { ...payload, homingTargetId: 'unit-host' }),
  )!;
  expect(refusals(await battle.order('guest', marked))).toHaveLength(1);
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

it('drops the bomb of a flying squad of the owner once', async () => {
  battle = await CrewBattle.open({
    authority: false,
    unitRefs: { 'unit-guest': `battlearmor:${sylph.id}` },
  });
  await battle.untilPhase(GamePhase.WeaponAttack);
  await battle.untilActive('unit-guest');
  const { position, ammoState } = battle.state.units['unit-guest'];
  const rack = Object.values(ammoState ?? {}).find(({ weaponType }) =>
    weaponType.includes('microbomb'),
  )!;
  const order = toServerIntent(
    hostedBattleIntent('peer', {
      kind: 'HexAttack',
      attackerId: 'unit-guest',
      targetKind: 'micro-bomb',
      hex: position,
      weaponIds: [rack.weaponId!],
    }),
  )!;
  expect(refusals(await battle.order('guest', order))).toEqual([]);
  await battle.nextPhase('host');
  expect(
    (await log()).find(({ type }) => type === GameEventType.HexAttackResolved)
      ?.payload,
  ).toMatchObject({ targetKind: 'micro-bomb', hex: position });
  expect(
    battle.state.units['unit-guest'].ammoState?.[rack.binId].remainingRounds,
  ).toBe(0);
});
