/**
 * The Cowl quirk in a player's battle and in the simulator (MegaMek 48fcb2f64
 * Mek.java:473-484, TWDamageManager.java:896-909).
 */
import {
  Facing,
  GameEventType,
  type IDamageAppliedPayload,
} from '@/types/gameplay';

import { catalogBattle, type CatalogUnitFile } from './catalogBattle';
import {
  ATLAS,
  find,
  payloads,
  plain,
  unit,
} from './catalogQuirks.test-helpers';
import { simulatedDuel } from './simulatedDuel';

const COWLED = 'Gunslinger GUN-1ERD';

/** Two medium lasers of 5 to the head of a unit whose torso faces `torso`. */
function shotInTheHead(target: CatalogUnitFile, torso: Facing) {
  const battle = catalogBattle(ATLAS, 2, target);
  battle.session.torsoTwist('target', torso);
  const lasers = battle.attacker.weapons.filter(({ name }) =>
    name.startsWith('Medium Laser'),
  );
  const now = () => battle.session.getSession().currentState.units.target;
  const armor = now().armor.head;
  // Each laser hits on 11 and then finds the head on 12.
  battle.fire([lasers[0].id], [6, 5, 6, 6]);
  const armorAfterOne = now().armor.head;
  const wounds = now().pilotWounds;
  battle.nextWeaponPhase();
  battle.session.torsoTwist('target', torso);
  battle.fire([lasers[1].id], [6, 5, 6, 6]);
  return {
    lost: [armor - armorAfterOne, armorAfterOne - now().armor.head],
    wounds,
    stopped: payloads<IDamageAppliedPayload>(
      battle,
      GameEventType.DamageApplied,
    )
      .filter(({ unitId }) => unitId === 'target')
      .map(({ cowlDamage }) => cowlDamage),
  };
}

describe('Cowl', () => {
  it('stops the first three points to the head, once a battle', () => {
    expect(shotInTheHead(unit(COWLED), Facing.Southeast)).toEqual({
      lost: [2, 5],
      wounds: 1,
      stopped: [3, undefined],
    });
  });

  it('stops nothing from straight ahead of the torso', () => {
    expect(shotInTheHead(unit(COWLED), Facing.South).stopped).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('is not there without the quirk', () => {
    expect(shotInTheHead(plain(COWLED), Facing.Southeast).lost[0]).toBe(5);
  });

  it('is spent once by each unit in a simulated battle', () => {
    const spent = Array.from({ length: 12 }, (_, seed) => {
      const totals = new Map<string, number>();
      for (const { type, payload } of simulatedDuel(seed + 1, find(COWLED))) {
        if (type !== GameEventType.DamageApplied) continue;
        const { unitId, cowlDamage = 0 } = payload as IDamageAppliedPayload;
        totals.set(unitId, (totals.get(unitId) ?? 0) + cowlDamage);
      }
      return [...totals.values()];
    }).flat();
    expect(Math.max(...spent)).toBe(3);
  });
});
