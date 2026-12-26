import type {
  IAttackResolvedPayload,
  IGameEvent,
  IGameSession,
  IPhysicalAttackResolvedPayload,
  IUnitGameState,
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
  hitsOf,
  type IGmHit,
  type IRefused,
  type IWorkedValues,
  landHit,
  resultOfHits,
} from './gmAttackResult';
import {
  type Correction,
  damageRefusal,
  heldDamageValues,
  structureLocationOf,
} from './gmDamageRules';
import { livingTroopers } from './infantry/smallUnitLocations';
import { getUnitOperability } from './unitOperability';

/** One attack of this turn as it stands: as rolled, or as last corrected. */
export interface IGmAttack extends IAttackMade, IGmAttackResult {
  /** The weapon that fired. A physical attack has its type instead. */
  readonly weaponId?: string;
  readonly attackType?: string;
}

/** What the game master rules the attack did instead. */
export interface IGmAttackRuling extends IGmAttackResult {
  readonly attackSequence: number;
}

const STANDS = 'Change what the attack did. This is how it stands.';

/** What the attack took, without the locations that lost nothing. */
function resultOf(
  { hit }: IAttackMade,
  { losses }: Pick<IOwnLosses, 'losses'> = { losses: new Map() },
): IGmAttackResult {
  if (!hit) return { hit };
  return resultOfHits(
    [...losses]
      .map(([location, { armor, structure }]) => ({
        location,
        damage: Number((armor + structure).toFixed(2)),
      }))
      .filter(({ damage }) => damage > 0),
  );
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
    return {
      ...attack,
      ...(ruled.hit ? resultOfHits(hitsOf(ruled)) : { hit: false }),
    };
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

/** The refusal, with its location where the ruling names several. */
function about(location: string, refusal: string, several: boolean): string {
  if (!several) return refusal;
  const words = location
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}: ${refusal}`;
}

/** Takes every hit of the ruling off the values. */
function landAll(
  unit: IUnitGameState,
  values: IWorkedValues,
  hits: readonly Partial<IGmHit>[],
): readonly IGmHit[] | IRefused {
  const landed = new Map<string, IGmHit>();
  for (const { location, damage } of hits) {
    if (!location || values.armor[location] === undefined)
      return { refusal: 'Choose the location that was hit.' };
    const refuse = (refusal: string): IRefused => ({
      refusal: about(location, refusal, hits.length > 1),
    });
    if (landed.has(location)) return refuse('Name each location once.');
    if (damage === undefined || !Number.isSafeInteger(damage) || damage < 1)
      return refuse(
        unit.combatState?.kind === 'platoon'
          ? 'Troopers lost must be a whole number, 1 or more.'
          : 'Points lost must be a whole number, 1 or more.',
      );
    const refused = landHit(values, { location, damage });
    if (refused) return refuse(refused.refusal);
    landed.set(location, { location, damage });
  }
  return [...landed.values()];
}

/**
 * The correction that makes this ruling true: takes back what the attack did
 * to the target's armor and structure, and puts the ruled damage in its place.
 * A refusal says why there is none. Critical hits, falls, heat, wounds and
 * spent ammunition stay as they are.
 */
export function gmAttackCorrection(
  session: IGameSession,
  { attackSequence, hit, location, damage, groups }: IGmAttackRuling,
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

  const hits = hit ? (groups ?? [{ location, damage }]) : [];
  const landed = landAll(unit, worked, hits);
  if ('refusal' in landed) return landed;

  const changes = [
    ...new Set([...touched, ...landed.map((made) => made.location)]),
  ]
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
    if (refusal)
      return { refusal: about(change.location, refusal, changes.length > 1) };
  }
  // Each of these may go, but not all of them.
  if (unit.combatState?.kind === 'squad' && livingTroopers(structure) === 0)
    return {
      refusal: 'One trooper must live: a correction does not destroy the unit.',
    };
  return {
    correction: {
      family: 'attack',
      unitId: attack.targetId,
      attackerId: attack.attackerId,
      attackSequence,
      ...(attack.weaponId !== undefined && { weaponId: attack.weaponId }),
      ...(attack.attackType !== undefined && { attackType: attack.attackType }),
      ...(hit ? resultOfHits(landed) : { hit }),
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
