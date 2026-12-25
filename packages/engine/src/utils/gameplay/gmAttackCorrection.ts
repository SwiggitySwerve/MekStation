import type {
  IAttackResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IGameSession,
  IGmCorrectionAppliedPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { replayToSequence } from './gameSessionReplay';
import { applyEvent } from './gameState/eventDispatch';
import {
  damageRefusal,
  heldDamageValues,
  structureLocationOf,
  type Correction,
} from './gmDamageRules';
import { getUnitOperability } from './unitOperability';

/** One attack of this turn as it stands: as rolled, or as last corrected. */
export interface IGmAttack {
  /** The sequence of the event that recorded it. */
  readonly attackSequence: number;
  readonly attackerId: string;
  readonly targetId: string;
  /** The weapon that fired. A physical attack has its type instead. */
  readonly weaponId?: string;
  readonly attackType?: string;
  readonly hit: boolean;
  /** The first location hit. */
  readonly location?: string;
  /** All of its damage. */
  readonly damage?: number;
  /** The damage landed in several groups, not at `location` alone. */
  readonly spread?: boolean;
}

/** What the game master rules the attack did instead. */
export interface IGmAttackRuling {
  readonly attackSequence: number;
  readonly hit: boolean;
  /** Where all of the damage goes. Read only for a hit. */
  readonly location?: string;
  readonly damage?: number;
}

const STANDS = 'Change what the attack did. This is how it stands.';
const HIDDEN =
  'An attack cannot be corrected in a battle with hidden information.';

function attackOf({ type, sequence, payload }: IGameEvent) {
  if (type === GameEventType.AttackResolved) {
    const shot = payload as IAttackResolvedPayload;
    return {
      attackSequence: sequence,
      attackerId: shot.attackerId,
      targetId: shot.targetId,
      weaponId: shot.weaponId,
      hit: shot.hit,
      location: shot.location ?? shot.hitGroups?.[0]?.location,
      damage: shot.damage,
      spread: (shot.hitGroups?.length ?? 0) > 1,
    } satisfies IGmAttack;
  }
  if (type !== GameEventType.PhysicalAttackResolved) return undefined;
  const melee = payload as IPhysicalAttackResolvedPayload;
  return melee.attackType === 'find-club'
    ? undefined
    : ({
        attackSequence: sequence,
        attackerId: melee.attackerId,
        targetId: melee.targetId,
        attackType: melee.attackType,
        hit: melee.hit,
        location: melee.location ?? melee.clusters?.[0]?.location,
        damage: melee.damage,
        spread: (melee.clusters?.length ?? 0) > 1,
      } satisfies IGmAttack);
}

function lastRuling(
  session: IGameSession,
  attackSequence: number,
): Correction<'attack'> | undefined {
  const event = session.events.findLast(({ type, payload }) => {
    if (type !== GameEventType.GmCorrectionApplied) return false;
    const correction = payload as IGmCorrectionAppliedPayload;
    return (
      correction.family === 'attack' &&
      correction.attackSequence === attackSequence
    );
  });
  return event?.payload as Correction<'attack'> | undefined;
}

/**
 * This turn's attacks on a BattleMech or vehicle still in the battle, in the
 * order they were made. None in a battle with hidden information.
 */
export function correctableAttacks(
  session: IGameSession,
): readonly IGmAttack[] {
  if (session.config.fogOfWar) return [];
  const { turn, units } = session.currentState;
  return session.events.flatMap((event) => {
    const attack = event.turn === turn ? attackOf(event) : undefined;
    const target = attack && units[attack.targetId];
    if (
      !target ||
      !heldDamageValues(target) ||
      !getUnitOperability(target).onField
    )
      return [];
    const ruled = lastRuling(session, attack.attackSequence);
    if (!ruled) return [attack];
    const { hit, location, damage } = ruled;
    return [{ ...attack, hit, location, damage, spread: false }];
  });
}

/**
 * An attack's own damage follows it at once, up to the first of these. A fall
 * hurts the same unit and does not name who caused it.
 */
const ENDS_ATTACK: ReadonlySet<GameEventType> = new Set([
  GameEventType.AttackResolved,
  GameEventType.PhysicalAttackResolved,
  GameEventType.PhaseChanged,
  GameEventType.GmCorrectionApplied,
  GameEventType.PSRResolved,
  GameEventType.UnitFell,
]);

type Points = Record<string, number>;

/**
 * The armor and structure points this attack took, by location, as rolled.
 * Undefined when ammunition exploded with it: that hurts the same unit and
 * looks the same. What a critical hit took is not counted, as it records no
 * damage.
 */
function pointsTaken(
  session: IGameSession,
  attack: IGmAttack,
): Points | undefined {
  const taken: Points = {};
  if (!attack.hit) return taken;
  let state = replayToSequence(session, attack.attackSequence);
  const from =
    session.events.findIndex((e) => e.sequence === attack.attackSequence) + 1;
  for (const event of session.events.slice(from)) {
    if (ENDS_ATTACK.has(event.type)) break;
    if (event.type === GameEventType.AmmoExplosion) return undefined;
    const before = state.units[attack.targetId];
    state = applyEvent(state, event);
    if (event.type !== GameEventType.DamageApplied) continue;
    const hurt = event.payload as IDamageAppliedPayload;
    // Few attacks name who did the damage.
    const other =
      hurt.sourceUnitId !== undefined &&
      hurt.sourceUnitId !== attack.attackerId;
    if (hurt.unitId !== attack.targetId || other || hurt.damage <= 0) continue;
    const held = before && heldDamageValues(before);
    if (!held) continue;
    const { location, armorRemaining, structureRemaining } = hurt;
    const inside = held.structure[structureLocationOf(location)] ?? 0;
    taken[location] =
      (taken[location] ?? 0) +
      Math.max(0, (held.armor[location] ?? 0) - armorRemaining) +
      Math.max(0, inside - structureRemaining);
  }
  return taken;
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
  if (session.config.fogOfWar) return { refusal: HIDDEN };
  const attack = correctableAttacks(session).find(
    (made) => made.attackSequence === attackSequence,
  );
  if (!attack)
    return {
      refusal:
        'Choose an attack of this turn on a BattleMech or vehicle still in the battle.',
    };
  const unit = session.currentState.units[attack.targetId];
  const struck = replayToSequence(session, attackSequence).units[
    attack.targetId
  ];
  const now = unit && heldDamageValues(unit);
  const before = struck && heldDamageValues(struck);
  if (!now || !before) return { refusal: STANDS };
  const armor: Points = { ...now.armor };
  const structure: Points = { ...now.structure };

  const ruled = lastRuling(session, attackSequence);
  const taken = !ruled
    ? pointsTaken(session, attack)
    : ruled.hit && ruled.location && ruled.damage
      ? { [ruled.location]: ruled.damage }
      : {};
  if (!taken)
    return {
      refusal:
        'Ammunition exploded with this attack, so its own damage cannot be told apart. Correct the damage of the unit instead.',
    };
  // Damage goes in from the outside, so it is taken back from the inside.
  for (const [at, points] of Object.entries(taken)) {
    const inside = structureLocationOf(at);
    const room = (before.structure[inside] ?? 0) - (structure[inside] ?? 0);
    const healed = Math.min(points, Math.max(0, room));
    structure[inside] = (structure[inside] ?? 0) + healed;
    const plate = armor[at] ?? 0;
    armor[at] = Math.max(
      plate,
      Math.min(before.armor[at] ?? 0, plate + points - healed),
    );
  }

  if (hit) {
    if (!location || armor[location] === undefined)
      return { refusal: 'Choose the location that was hit.' };
    if (damage === undefined || !Number.isSafeInteger(damage) || damage < 1)
      return { refusal: 'Damage must be a whole number, 1 or more.' };
    const inside = structureLocationOf(location);
    const most = armor[location] + (structure[inside] ?? 0);
    if (damage > most)
      return {
        refusal: `This location can take ${most} damage at most. A correction does not carry damage on to the next one.`,
      };
    const plate = Math.min(damage, armor[location]);
    armor[location] -= plate;
    structure[inside] = (structure[inside] ?? 0) - (damage - plate);
  }

  const changes = [
    ...new Set([...Object.keys(taken), ...(hit ? [location!] : [])]),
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
    const refusal = damageRefusal(session, unit, {
      family: 'damage',
      unitId: unit.id,
      ...change,
    });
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
  const { changes, ...rest } = worked.correction;
  const same =
    Object.entries(rest).every(
      ([key, value]) => correction[key as keyof typeof rest] === value,
    ) &&
    changes.length === correction.changes.length &&
    changes.every((change, index) => {
      const sent = correction.changes[index];
      return (
        sent?.location === change.location &&
        sent.armor === change.armor &&
        sent.structure === change.structure
      );
    });
  return same
    ? undefined
    : 'The battle has moved on since this correction was made. Choose the attack again.';
}
