import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import { deriveLabelNames } from '@/components/gameplay/tabletop/labelNames';
import {
  mountKey,
  revealedWeaponNames,
} from '@/lib/battle-session/battleWeaponNames';
import {
  correctableAttacks,
  gmAttackCorrection,
  type IGmAttack,
  type IGmAttackRuling,
} from '@/utils/gameplay/gmAttackCorrection';
import { physicalAttackTypeLabel } from '@/utils/gameplay/physicalAttacks/types';

export const NO_ATTACK =
  'No attack of this turn can be corrected. It takes one on a BattleMech or vehicle still in the battle.';

/** The attack as it stands, which the battle refuses until it is edited. */
export function uncorrectedAttack({
  targetId,
  attackerId,
  attackSequence,
  hit,
  location,
  damage,
}: IGmAttack): GmCombatInterventionCorrection {
  return {
    family: 'attack-resolution',
    unitId: targetId,
    attackerId,
    attackSequence,
    hit,
    location,
    damage,
    changes: [],
  };
}

/** The correction for a ruling. One the battle refuses changes nothing. */
export function ruledAttack(
  session: IGameSession,
  attack: IGmAttack,
  ruling: IGmAttackRuling,
): GmCombatInterventionCorrection & { readonly family: 'attack-resolution' } {
  const worked = gmAttackCorrection(session, ruling);
  return 'correction' in worked
    ? { ...worked.correction, family: 'attack-resolution' }
    : {
        ...ruling,
        family: 'attack-resolution',
        unitId: attack.targetId,
        attackerId: attack.attackerId,
        changes: [],
      };
}

/** This turn's attacks, the latest first, each with a label of its own. */
export function attackChoices(session: IGameSession) {
  // The names on the map, which tell two units of one design apart.
  const units = deriveLabelNames(
    session.units.map(({ id, name, side }) => ({
      unitId: id,
      name,
      side,
      designation: name,
    })),
  );
  const nameOf = (id: string) => units.get(id)?.full ?? 'Unknown unit';
  const weapons = revealedWeaponNames(session.events);
  const seen = new Map<string, number>();
  const labelled = correctableAttacks(session).map((attack) => {
    const { attackerId, targetId, weaponId, attackType } = attack;
    const by = attackType
      ? physicalAttackTypeLabel(attackType).replace(/[-_]/g, ' ')
      : ((weaponId && weapons[mountKey(attackerId, weaponId)]) ?? 'Shot');
    const made = `${nameOf(attackerId)}, ${by} at ${nameOf(targetId)}`;
    const count = (seen.get(made) ?? 0) + 1;
    seen.set(made, count);
    const did = !attack.hit
      ? 'miss'
      : [
          'hit',
          attack.spread
            ? 'several locations'
            : attack.location && unitLocationDisplayLabel(attack.location),
          attack.damage ? `for ${attack.damage}` : undefined,
        ]
          .filter(Boolean)
          .join(' ');
    return {
      attack,
      value: String(attack.attackSequence),
      label: `${made}${count > 1 ? ` (${count})` : ''}: ${did}`,
    };
  });
  return labelled.reverse();
}
