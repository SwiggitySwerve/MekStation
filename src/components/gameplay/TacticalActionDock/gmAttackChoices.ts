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
import { isSupportedPhysicalAttackType } from '@/utils/gameplay/physicalAttacks/types';

import { attackTypeLabel } from '../PhysicalAttackPanel.helpers';

export const NO_ATTACK = 'No attack to correct';

/** The attack as it stands, which the battle refuses until it is edited. */
export function uncorrectedAttack({
  targetId,
  attackerId,
  attackSequence,
  hit,
  location,
  damage,
  groups,
}: IGmAttack): GmCombatInterventionCorrection {
  return {
    family: 'attack-resolution',
    unitId: targetId,
    attackerId,
    attackSequence,
    hit,
    location,
    damage,
    groups,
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

/** The names on the map, which tell two units of one design apart. */
export function battleUnitNames(session: IGameSession): (id: string) => string {
  const units = deriveLabelNames(
    session.units.map(({ id, name, designName, side }) => ({
      unitId: id,
      name,
      designName,
      side,
      designation: name,
    })),
  );
  return (id) => units.get(id)?.full ?? 'Unknown unit';
}

/** Labels, the second and later ones of one name with a number. */
export function numbered(): (name: string, rest: string) => string {
  const seen = new Map<string, number>();
  return (name, rest) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return `${name}${count > 1 ? ` (${count})` : ''}${rest}`;
  };
}

/** This turn's attacks, the latest first, each with a label of its own. */
export function attackChoices(session: IGameSession) {
  const nameOf = battleUnitNames(session);
  const weapons = revealedWeaponNames(session.events);
  const label = numbered();
  const labelled = correctableAttacks(session).map((attack) => {
    const { attackerId, targetId, weaponId, attackType } = attack;
    const by = attackType
      ? isSupportedPhysicalAttackType(attackType)
        ? attackTypeLabel(attackType)
        : attackType.replace(/[-_]/g, ' ')
      : ((weaponId && weapons[mountKey(attackerId, weaponId)]) ?? 'Shot');
    // Two lines and no sentence: who at whom, then by what and what it did.
    const made = `${nameOf(attackerId)} → ${nameOf(targetId)}\n${by}`;
    const did = !attack.hit
      ? 'Miss'
      : [
          'Hit',
          attack.groups
            ? 'several locations'
            : attack.location && unitLocationDisplayLabel(attack.location),
          attack.damage ? `for ${attack.damage}` : undefined,
        ]
          .filter(Boolean)
          .join(' ');
    return {
      attack,
      value: String(attack.attackSequence),
      label: label(made, ` · ${did}`),
    };
  });
  return labelled.reverse();
}
