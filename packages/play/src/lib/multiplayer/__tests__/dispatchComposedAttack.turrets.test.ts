/** A hosted or campaign volley turns the turrets it names before it fires. */
import { describe, expect, it } from '@jest/globals';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { Facing, GameEventType } from '@/types/gameplay';

import { dispatchComposedAttack } from '../server/dispatchComposedAttack';

/** Front turret: Bombast Laser. Rear (main) turret: Light AC/5. */
function vedette() {
  const battle = catalogBattle('vehicles/Vedette Medium Tank V-G7X', 3);
  const weapon = (name: RegExp) =>
    battle.attacker.weapons.find((w) => name.test(w.id))!.id;
  const real = battle.session;
  // A catalog battle is not sequenced, which only this dispatch asks about.
  const session = {
    getSession: () => {
      const live = real.getSession();
      return {
        ...live,
        currentState: { ...live.currentState, sequencedTurns: true },
      };
    },
    getGrid: () => real.getGrid(),
    getUnitWeapons: (id: string) => real.getUnitWeapons(id),
    torsoTwist: real.torsoTwist.bind(real),
    pivotTurret: real.pivotTurret.bind(real),
    applyVolley: real.applyVolley.bind(real),
  } as unknown as InteractiveSession;
  return {
    session,
    intent: {
      kind: 'Attack' as const,
      attackerId: 'attacker',
      targetId: 'target',
      weaponIds: [weapon(/bombast/), weapon(/light-auto-cannon/)],
    },
  };
}

describe('a composed volley from a vehicle with two turrets', () => {
  it('turns each turret it names, then fires', () => {
    const { session, intent } = vedette();
    dispatchComposedAttack(session, {
      ...intent,
      secondaryFacing: Facing.Northeast,
      frontTurretFacing: Facing.Northwest,
    });
    const { currentState, events } = session.getSession();
    expect(currentState.units.attacker).toMatchObject({
      secondaryFacing: Facing.Northeast,
      frontTurretOffset: Facing.Northwest,
    });
    expect(
      events.filter((e) => e.type === GameEventType.AttackDeclared),
    ).toHaveLength(1);
  });

  it('refuses the volley when a turret is named twice in a turn', () => {
    const { session, intent } = vedette();
    session.pivotTurret('attacker', Facing.Northeast, 'front');
    expect(() =>
      dispatchComposedAttack(session, {
        ...intent,
        frontTurretFacing: Facing.Northwest,
      }),
    ).toThrow('Invalid target or weapon selection');
  });
});
