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
import { coordToKey } from '@/utils/gameplay/hexMath';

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

/** `unit-guest` is active and light woods stand next to it. */
async function open() {
  battle = await CrewBattle.open({
    terrain: ({ hexes }) =>
      hexes.set(coordToKey(WOODS), {
        ...hexes.get(coordToKey(WOODS))!,
        terrain: TerrainType.LightWoods,
      }),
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
