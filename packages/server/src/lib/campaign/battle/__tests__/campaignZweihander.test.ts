/** A player's two-handed (Zweihander) blow in a server-run battle. */
import type { IPhysicalAttackResolvedPayload } from '@/types/gameplay';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { GameEventType } from '@/types/gameplay';
import { limbsOfOrder } from '@/utils/gameplay/physicalAttacks/bothArms';
import { calculatePhysicalDamage } from '@/utils/gameplay/physicalAttacks/damage';

import {
  chooseCampaignAction,
  stepCampaignAutomation,
} from '../campaignAutomation';
import {
  CampaignActionRefused,
  resolveCampaignAction,
  type ICampaignBattle,
} from '../campaignBattle';
import { battleOf } from './systemOrders.test-helpers';

const VALIANT = 'battlemechs/5-civil-war/standard/Valiant VLN-3T';
const VALIANT_TONNAGE = 30;

const battleFor = (seed: number, abilities?: readonly string[]) =>
  battleOf(VALIANT, VALIANT, seed, abilities);

/** Plays until a two-handed blow is the next order, without giving it. */
function beforeTwoHanded(seed: number): ICampaignBattle {
  let live = battleFor(seed, ['zweihander']);
  for (let step = 0; step < 600; step++) {
    const next = chooseCampaignAction(live);
    if (next.kind === 'Physical' && next.twoHandedZweihander) break;
    if (live.session.currentState.turn >= 12) break;
    live = stepCampaignAutomation(live);
  }
  return live;
}

/** Gives the order, then passes and advances until it has resolved. */
function resolved(
  battle: ICampaignBattle,
  order: unknown,
): IPhysicalAttackResolvedPayload {
  const attackerId = (order as { attackerId: string }).attackerId;
  let live = resolveCampaignAction(battle, order);
  for (let step = 0; step < 6; step++) {
    const found = live.session.events
      .slice(battle.session.events.length)
      .find(
        (event) =>
          event.type === GameEventType.PhysicalAttackResolved &&
          (event.payload as IPhysicalAttackResolvedPayload).attackerId ===
            attackerId,
      );
    if (found) return found.payload as IPhysicalAttackResolvedPayload;
    live = stepCampaignAutomation(live);
  }
  throw new Error('The blow never resolved');
}

it("takes a Zweihander pilot's two-handed blow and refuses anyone else's", async () => {
  const battle = await findBattle({
    needs: 'a two-handed blow that hits',
    firstSeed: 1,
    seeds: 80,
    play: (seed) => beforeTwoHanded(seed),
    fits: (live) => {
      const order = chooseCampaignAction(live);
      return (
        order.kind === 'Physical' &&
        order.twoHandedZweihander === true &&
        resolved(live, order).hit
      );
    },
  });
  const order = chooseCampaignAction(battle);
  if (order.kind !== 'Physical') throw new Error('Expected a physical order');

  const damage = (twoHandedZweihander: boolean) =>
    calculatePhysicalDamage({
      attackerTonnage: VALIANT_TONNAGE,
      attackType: order.attackType,
      limb: limbsOfOrder(order.limb)[0],
      pilotingSkill: 4,
      componentDamage:
        battle.session.currentState.units[order.attackerId].componentDamage!,
      pilotAbilities: ['zweihander'],
      twoHandedZweihander,
    }).targetDamage;

  expect(damage(true)).toBeGreaterThan(damage(false));
  expect(resolved(battle, order).damage).toBe(damage(true));

  // The same orders replayed for a pilot without the ability.
  const unskilled = battle.commands.reduce(
    (live, command) => resolveCampaignAction(live, command.action),
    battleFor(battle.session.config.seed!),
  );
  expect(() => resolveCampaignAction(unskilled, order)).toThrow(
    CampaignActionRefused,
  );
  // The order an older client sends, without the field, still works.
  const { twoHandedZweihander: _, ...oneHanded } = order;
  expect(() => resolveCampaignAction(unskilled, oneHanded)).not.toThrow();
});
