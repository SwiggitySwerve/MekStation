/** Conventional infantry attacks the legs of a 'Mech in its own hex. */
import {
  GameEventType,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

/** The leg attack a platoon's player orders, or undefined when refused. */
function legOrder(platoon: string) {
  const battle = catalogBattle(`infantry/${platoon}`, 0);
  battle.session.advancePhase();
  battle.session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  return battle.session
    .getSession()
    .events.find(({ type }) => type === GameEventType.PhysicalAttackDeclared)
    ?.payload as IPhysicalAttackDeclaredPayload | undefined;
}

it.each([
  // Anti-'Mek skill 5 and 22 or more troopers (Compute.java:6082-6097).
  ['clan-foot-point-anti-mech-flamer', 5],
  // Without anti-'Mek gear the skill is 8 (ConvInfantry.java:279-285).
  ['ceremonial-guard-otomo-guard', 8],
  // 14 troopers (+5), no gear (8), mountain troops (-2).
  ['foot-platoon-rifle-mountain', 11],
])('%s needs %i', (platoon, needed) => {
  expect(legOrder(platoon)).toMatchObject({
    attackType: 'leg-attack',
    toHitNumber: needed,
  });
});

// ConvInfantry.java:287-290. Beasts of every catalog size may attack legs but
// monstrous ones (InfantryMount.java:49-53): see swarmRest.test.ts.
it.each([
  'bridge-builder-engineers-take-the-time-iii-chi;-forty-eighth-division',
  'ceremonial-guard-caesars-royal-guard;-marion-hegemony',
])('%s may not attack legs', (platoon) => {
  expect(legOrder(platoon)).toBeUndefined();
});

it('does 4 points to a leg whatever the platoon (LegAttackHandler.java:105)', () => {
  const battle = catalogBattle('infantry/clan-foot-point-anti-mech-flamer', 0);
  battle.session.advancePhase();
  battle.session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  battle.load([6, 6, 1].flatMap((die) => [die, 3]));
  battle.session.advancePhase();
  const resolved = battle.session
    .getSession()
    .events.find(
      ({ type }) => type === GameEventType.PhysicalAttackResolved,
    )?.payload;
  expect(resolved).toMatchObject({ hit: true, damage: 4 });
});
