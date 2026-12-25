/**
 * A vibroblade the player switches on, between catalog units: damage
 * (ClubAttackAction.java:132-144), heat (MekWithArms.java:242-265 and
 * HeatResolver.java:429-442) and an instant switch (MiscType.java:4347),
 * MegaMek 48fcb2f64a1b.
 */
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IHeatPayload,
  type IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';
import { SwitchEquipmentIntentSchema } from '@/types/multiplayer/Protocol';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { standingHeat } from '@/utils/gameplay/heat';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';

import { closeQuarters, type MeleeBattle } from './meleeBattle';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 40 tons, small vibroblade in the left arm. */
const ASSASSIN = "battlemechs/4-clan-invasion/standard/Assassin 'Servitor'";
/** 75 tons, medium vibroblade in the left arm, Triple Strength Myomer. */
const URAEUS = 'battlemechs/6-dark-age/experimental/Uraeus UAE-7R';
/** 70 tons, large vibroblade in the right arm. */
const HACHIWARA = 'battlemechs/4-clan-invasion/standard/Hachiwara HCA-3T';

function duel(attacker: string): MeleeBattle {
  const battle = closeQuarters(attacker, ATLAS);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  battle.session.completePhysicalAttack('target');
  return battle;
}

const unit = ({ session }: MeleeBattle) =>
  session.getSession().currentState.units.attacker;

const orders = ({ session }: MeleeBattle) =>
  equipmentOrders(session.getSession(), 'attacker').filter((order) =>
    order.label.startsWith('Vibroblade'),
  );

/** Give the blade's order as the player's button does. */
function switchBlade(battle: MeleeBattle): void {
  const [order] = orders(battle);
  battle.session.switchEquipment('attacker', order.on, order.weaponId);
}

const blade = (battle: MeleeBattle, tsm = false) =>
  getEligiblePhysicalAttacks(
    { ...unit(battle), ...(tsm && { hasTSM: true, heat: 9 }) },
    battle.session.getSession().currentState.units.target,
    {
      attackerTonnage: battle.attacker.tonnage ?? 0,
      attackerPilotingSkill: 5,
    },
  )
    .filter((row) => ['sword', 'vibroblade'].includes(row.attackType))
    .map((row) => [
      row.attackType,
      row.toHit.finalToHit,
      row.damage.targetDamage,
    ]);

/** The heat the attacker makes from here to the end of the turn. */
function heatOfTheTurn({ session }: MeleeBattle): number {
  const from = session.getSession().events.length;
  while (session.getSession().currentState.phase !== GamePhase.Heat) {
    session.advancePhase();
  }
  session.advancePhase();
  return session
    .getSession()
    .events.slice(from)
    .filter(
      ({ type, actorId }) =>
        type === GameEventType.HeatGenerated && actorId === 'attacker',
    )
    .reduce(
      (total, { payload }) => total + (payload as IHeatPayload).amount,
      0,
    );
}

describe('a vibroblade', () => {
  it.each([
    ['small', ASSASSIN, 'left_arm', 5, 7, 3],
    ['medium', URAEUS, 'left_arm', 9, 10, 5],
    ['large', HACHIWARA, 'right_arm', 8, 14, 7],
  ] as const)(
    '%s swings as a sword until switched on, at once',
    (_size, name, location, swordDamage, damage, heat) => {
      const battle = duel(name);
      expect(blade(battle)).toEqual([['sword', 3, swordDamage]]);
      const cold = standingHeat(unit(battle));
      expect(orders(battle)).toMatchObject([
        {
          on: true,
          weaponId: `vibroblade:${location}`,
          detail: `${location === 'left_arm' ? 'Left' : 'Right'} Arm. Hits for ${damage} at once. Makes ${heat} heat a turn while on.`,
          question: { title: 'Turn On Vibroblade?', confirm: 'Turn On' },
        },
      ]);

      switchBlade(battle);
      expect(blade(battle)).toEqual([['vibroblade', 3, damage]]);
      expect(blade(battle, true)).toEqual([['vibroblade', 3, damage]]);
      expect(standingHeat(unit(battle))).toBe(cold + heat);
      expect(orders(battle)).toMatchObject([
        { on: false, question: { title: 'Turn Off Vibroblade?' } },
      ]);

      switchBlade(battle);
      expect(blade(battle)).toEqual([['sword', 3, swordDamage]]);
      expect(standingHeat(unit(battle))).toBe(cold);
    },
  );

  it('switched on lands its damage and heats the turn', () => {
    const control = heatOfTheTurn(duel(URAEUS));
    const battle = duel(URAEUS);
    switchBlade(battle);
    battle.session.applyPhysicalAttack('attacker', 'target', 'vibroblade');
    // Attack 6 + 6, location 6 + 1; the battle takes each pair's first face.
    battle.load([6, 3, 6, 3, 6, 3, 1, 3]);
    expect(heatOfTheTurn(battle)).toBe(control + 5);
    const resolved = battle.session
      .getSession()
      .events.find(({ type }) => type === GameEventType.PhysicalAttackResolved)
      ?.payload as IPhysicalAttackResolvedPayload;
    expect(resolved).toMatchObject({
      attackType: 'vibroblade',
      hit: true,
      damage: 10,
    });
  });

  it('takes the same order from a hosted match', () => {
    const [order] = orders(duel(URAEUS));
    expect(
      SwitchEquipmentIntentSchema.safeParse({
        kind: 'SwitchEquipment',
        unitId: 'attacker',
        on: order.on,
        weaponId: order.weaponId,
      }).success,
    ).toBe(true);
  });
});
