import type {
  IAttackResolvedPayload,
  IGameEvent,
  IGameSession,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import {
  type IOwnLosses,
  lastRulingOf,
  rolledLosses,
  valuesWithout,
} from './gmAttackLosses';
import {
  type IAttackMade,
  type IGmAttackResult,
  landHit,
} from './gmAttackResult';
import {
  type Correction,
  damageRefusal,
  heldDamageValues,
  structureLocationOf,
} from './gmDamageRules';
import { getUnitOperability } from './unitOperability';

/** One attack of this turn as it stands: as rolled, or as last corrected. */
export interface IGmAttack extends IAttackMade, IGmAttackResult {
  /** The weapon that fired. A physical attack has its type instead. */
  readonly weaponId?: string;
  readonly attackType?: string;
}

/** What the game master rules the attack did instead. */
export interface IGmAttackRuling {
  readonly attackSequence: number;
  readonly hit: boolean;
  /** Where it hit and the points it takes there. Read only for a hit. */
  readonly location?: string;
  readonly damage?: number;
}

const STANDS = 'Change what the attack did. This is how it stands.';

/** What the attack took, without the locations that lost nothing. */
function resultOf(
  { hit }: IAttackMade,
  { losses }: Pick<IOwnLosses, 'losses'> = { losses: new Map() },
): IGmAttackResult {
  if (!hit) return { hit };
  const groups = [...losses]
    .map(([location, { armor, structure }]) => ({
      location,
      // Support weapons take hundredths of a point.
      damage: Number((armor + structure).toFixed(2)),
    }))
    .filter(({ damage }) => damage > 0);
  const [first] = groups;
  if (!first) return { hit };
  return {
    hit,
    location: first.location,
    damage: Number(
      groups.reduce((sum, { damage }) => sum + damage, 0).toFixed(2),
    ),
    ...(groups.length > 1 && { groups }),
  };
}

type Made = IAttackMade & Pick<IGmAttack, 'weaponId' | 'attackType'>;

function attackOf({ type, sequence, payload }: IGameEvent): Made | undefined {
  if (type === GameEventType.AttackResolved) {
    const { attackerId, targetId, weaponId, hit } =
      payload as IAttackResolvedPayload;
    return { attackSequence: sequence, attackerId, targetId, weaponId, hit };
  }
  if (type !== GameEventType.PhysicalAttackResolved) return undefined;
  const { attackerId, targetId, attackType, hit } =
    payload as IPhysicalAttackResolvedPayload;
  return attackType === 'find-club'
    ? undefined
    : { attackSequence: sequence, attackerId, targetId, attackType, hit };
}

/**
 * This turn's attacks on a unit still in the battle, in the order they were
 * made.
 */
export function correctableAttacks(
  session: IGameSession,
): readonly IGmAttack[] {
  const { turn, units } = session.currentState;
  const made = session.events.flatMap((event) => {
    const attack = event.turn === turn ? attackOf(event) : undefined;
    const target = attack && units[attack.targetId];
    return target && getUnitOperability(target).onField ? [attack] : [];
  });
  const rolled = rolledLosses(session, made);
  return made.map((attack) => {
    const ruled = lastRulingOf(session.events, attack.attackSequence)?.payload;
    if (!ruled)
      return {
        ...attack,
        ...resultOf(attack, rolled.get(attack.attackSequence)),
      };
    const { hit, location, damage } = ruled;
    return { ...attack, hit, ...(hit && { location, damage }) };
  });
}

/** Why no ruling on this attack can be worked out, or undefined. */
export function attackStays(
  session: IGameSession,
  attack: IGmAttack,
): string | undefined {
  const worked = valuesWithout(session, attack);
  return 'refusal' in worked ? worked.refusal : undefined;
}

/**
 * The correction that makes this ruling true: takes back what the attack did
 * to the target's armor and structure, and puts the ruled damage in its place.
 * A refusal says why there is none. Critical hits, falls, heat, wounds and
 * spent ammunition stay as they are.
 */
export function gmAttackCorrection(
  session: IGameSession,
  { attackSequence, hit, location, damage }: IGmAttackRuling,
):
  | { readonly correction: Correction<'attack'> }
  | { readonly refusal: string } {
  const attack = correctableAttacks(session).find(
    (made) => made.attackSequence === attackSequence,
  );
  const unit = attack && session.currentState.units[attack.targetId];
  if (!attack || !unit)
    return {
      refusal: 'Choose an attack of this turn on a unit still in the battle.',
    };
  const now = heldDamageValues(unit);
  const worked = valuesWithout(session, attack);
  if ('refusal' in worked) return worked;
  const { armor, structure, touched } = worked;

  if (hit) {
    if (!location || armor[location] === undefined)
      return { refusal: 'Choose the location that was hit.' };
    if (damage === undefined || !Number.isSafeInteger(damage) || damage < 1)
      return {
        refusal:
          unit.combatState?.kind === 'platoon'
            ? 'Troopers lost must be a whole number, 1 or more.'
            : 'Points lost must be a whole number, 1 or more.',
      };
    const refused = landHit(worked, { location, damage });
    if (refused) return refused;
  }

  const changes = [...new Set([...touched, ...(hit ? [location!] : [])])]
    .map((at) => ({
      location: at,
      armor: armor[at] ?? 0,
      structure: structure[structureLocationOf(at)] ?? 0,
    }))
    .filter(
      (set) =>
        set.armor !== now.armor[set.location] ||
        set.structure !== now.structure[structureLocationOf(set.location)],
    );
  if (changes.length === 0) return { refusal: STANDS };
  for (const change of changes) {
    const refusal = damageRefusal(
      session,
      unit,
      { family: 'damage', unitId: unit.id, ...change },
      true,
    );
    if (refusal) return { refusal };
  }
  return {
    correction: {
      family: 'attack',
      unitId: attack.targetId,
      attackerId: attack.attackerId,
      attackSequence,
      ...(attack.weaponId !== undefined && { weaponId: attack.weaponId }),
      ...(attack.attackType !== undefined && { attackType: attack.attackType }),
      hit,
      ...(hit && { location, damage }),
      was: {
        hit: attack.hit,
        ...(attack.location !== undefined && { location: attack.location }),
        ...(attack.damage !== undefined && { damage: attack.damage }),
        ...(attack.groups && { groups: attack.groups }),
      },
      changes,
    },
  };
}

/**
 * Why this correction of an attack cannot be applied, or undefined. Its values
 * must be exactly the ones the battle works out for the same ruling.
 */
export function gmAttackRefusal(
  session: IGameSession,
  correction: Correction<'attack'>,
): string | undefined {
  const worked = gmAttackCorrection(session, correction);
  if ('refusal' in worked) return worked.refusal;
  if (correction.changes.length === 0) return STANDS;
  return toCanonicalJson(worked.correction) === toCanonicalJson(correction)
    ? undefined
    : 'The battle has moved on since this correction was made. Choose the attack again.';
}
