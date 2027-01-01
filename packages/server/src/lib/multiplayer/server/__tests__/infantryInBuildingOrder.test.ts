/** The host refuses a shot from outside at infantry in a building. */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAttackInvalidPayload, IHex } from '@/types/gameplay';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { hostedBattleIntent } from '@/lib/multiplayer/hostedBattleIntent';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';
import {
  attackRefusal,
  INFANTRY_PROTECTED,
} from '@/utils/gameplay/attackRefusal';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { CREW_MATCH, CrewBattle } from './coopUnitControl.test-helpers';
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

/** The owner of `unit-guest` fires at the platoon, in a bunker or not. */
async function shoot(bunker: boolean) {
  battle = await CrewBattle.open({
    authority: false,
    meta: (meta) => ({
      ...meta,
      unitBootstrap: meta.unitBootstrap?.map((unit) =>
        unit.unitId === 'opponent'
          ? { ...unit, unitRef: 'infantry:foot-platoon-rifle' }
          : unit,
      ),
    }),
  });
  await battle.untilPhase(GamePhase.WeaponAttack);
  await battle.untilActive('unit-guest');
  const session = Reflect.get(battle.host, 'session') as InteractiveSession;
  if (bunker) {
    const key = coordToKey(battle.state.units.opponent.position);
    const hexes = session.getGrid().hexes as Map<string, IHex>;
    hexes.set(key, {
      ...hexes.get(key)!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Building, level: 1, constructionFactor: 120 },
      ]),
    });
  }
  const weapons = (
    Reflect.get(session, 'weaponsByUnit') as Map<string, { id: string }[]>
  ).get('unit-guest')!;
  const order = toServerIntent(
    hostedBattleIntent('peer', {
      kind: 'Attack',
      attackerId: 'unit-guest',
      targetId: 'opponent',
      weaponIds: [weapons.find(({ id }) => id.includes('lrm-20'))!.id],
    }),
  )!;
  await battle.order('guest', order);
  return (await battle.store.getEvents(CREW_MATCH)).filter(
    ({ type, actorId }) =>
      actorId === 'unit-guest' &&
      (type === GameEventType.AttackDeclared ||
        type === GameEventType.AttackInvalid),
  );
}

it('takes the shot in the open', async () => {
  expect(await shoot(false)).toEqual([
    expect.objectContaining({ type: GameEventType.AttackDeclared }),
  ]);
});

it('refuses it into a bunker, and says why', async () => {
  const refused = await shoot(true);
  expect(refused.map(({ type }) => type)).toEqual([
    GameEventType.AttackInvalid,
  ]);
  // The player reads the refusal through this function (`client.ts`).
  expect(attackRefusal(refused[0].payload as IAttackInvalidPayload)).toBe(
    `${INFANTRY_PROTECTED}.`,
  );
});
