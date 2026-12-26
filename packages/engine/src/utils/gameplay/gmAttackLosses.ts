/**
 * What an attack of this turn cost its target, and the target's armor and
 * structure without it. A battle records what is left after a hit, not what
 * the hit alone took, so that is worked out from the log.
 */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IGameSession,
  IGmCorrectionAppliedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { replayToSequence } from './gameSessionReplay';
import { applyEvent } from './gameState/eventDispatch';
import {
  hitsOf,
  type IAttackMade,
  type IRefused,
  type IWorkedValues,
  landHit,
} from './gmAttackResult';
import {
  armorKeyOf,
  type Correction,
  heldDamageValues,
  structureLocationOf,
} from './gmDamageRules';

/** The points one attack took at a location. */
interface ILoss {
  readonly armor: number;
  readonly structure: number;
}

type Losses = Map<string, ILoss>;

const EXPLODED =
  'Something exploded with this attack, so its own damage cannot be told apart. Correct the damage of the unit instead.';
const KILLED_LATER =
  'A later hit killed the trooper this attack hit, so it cannot be told whether he would have lived. Correct the damage of the unit instead.';
const PASSED_ON =
  'A later hit went on through a location this attack hit, and more of it would have stayed there. Correct the damage of the unit instead.';
const LOST_OTHERWISE =
  'A location this attack hit was then lost to a critical hit or with its side torso, and that stays.';

const kindOf = (unit: IUnitGameState) => unit.combatState?.kind;

const copyOf = (unit: IUnitGameState): IWorkedValues => {
  const { armor, structure } = heldDamageValues(unit);
  return { armor: { ...armor }, structure: { ...structure } };
};

/**
 * An attack's own damage follows it at once, up to the first of these. A fall
 * hurts the same unit and does not name who caused it.
 */
const ENDS_ATTACK: ReadonlySet<GameEventType> = new Set([
  GameEventType.AttackResolved,
  GameEventType.HexAttackResolved,
  GameEventType.PhysicalAttackResolved,
  GameEventType.PhaseChanged,
  GameEventType.GmCorrectionApplied,
  GameEventType.PSRResolved,
  GameEventType.UnitFell,
]);

export function lastRulingOf(
  events: readonly IGameEvent[],
  attackSequence: number,
):
  | { readonly sequence: number; readonly payload: Correction<'attack'> }
  | undefined {
  const event = events.findLast(({ type, payload }) => {
    if (type !== GameEventType.GmCorrectionApplied) return false;
    const correction = payload as IGmCorrectionAppliedPayload;
    return (
      correction.family === 'attack' &&
      correction.attackSequence === attackSequence
    );
  });
  return (
    event && {
      sequence: event.sequence,
      payload: event.payload as Correction<'attack'>,
    }
  );
}

/** The locations a recorded hit or correction changed on the unit. */
function changedBy(
  { type, payload }: IGameEvent,
  unit: IUnitGameState,
): readonly string[] {
  if (type === GameEventType.DamageApplied) {
    const hurt = payload as IDamageAppliedPayload;
    return hurt.unitId === unit.id && hurt.damage > 0
      ? [armorKeyOf(unit, hurt.location)]
      : [];
  }
  if (type !== GameEventType.GmCorrectionApplied) return [];
  const correction = payload as IGmCorrectionAppliedPayload;
  if (correction.family === 'damage' && correction.unitId === unit.id)
    return [correction.location];
  return correction.family === 'attack' && correction.unitId === unit.id
    ? correction.changes.map(({ location }) => location)
    : [];
}

/** The points two states of a unit differ by at a location. */
function lostBetween(
  held: IWorkedValues,
  left: IWorkedValues,
  location: string,
): ILoss {
  const inside = structureLocationOf(location);
  return {
    armor: (held.armor[location] ?? 0) - (left.armor[location] ?? 0),
    structure: (held.structure[inside] ?? 0) - (left.structure[inside] ?? 0),
  };
}

export interface IOwnLosses {
  readonly losses: Losses;
  /** The events that recorded them. */
  readonly events: ReadonlySet<number>;
  /** Something exploded with the attack. What it took is not in the losses. */
  readonly exploded: boolean;
}

/** What later hits did inside, through one location. */
interface ILater {
  /** The damage that went past the armor. */
  readonly damage: number;
  /** The structure it cost. */
  readonly structure: number;
}

/** What each of these attacks took as it was rolled, by its sequence. */
export function rolledLosses(
  session: IGameSession,
  attacks: readonly IAttackMade[],
): ReadonlyMap<number, IOwnLosses> {
  const rolled = new Map<
    number,
    IOwnLosses & { losses: Losses; events: Set<number>; exploded: boolean }
  >();
  if (attacks.length === 0) return rolled;
  const bySequence = new Map(
    attacks.map((attack) => [attack.attackSequence, attack]),
  );
  const first = Math.min(...bySequence.keys());
  const last = Math.max(...bySequence.keys());
  let state = replayToSequence(session, first - 1);
  let current: IAttackMade | undefined;
  for (const event of session.events) {
    if (event.sequence < first) continue;
    if (ENDS_ATTACK.has(event.type)) {
      const next = bySequence.get(event.sequence);
      if (!next && event.sequence > last) break;
      current = next?.hit ? next : undefined;
      if (current)
        rolled.set(event.sequence, {
          losses: new Map(),
          events: new Set(),
          exploded: false,
        });
    }
    const before = current && state.units[current.targetId];
    state = applyEvent(state, event);
    const after = current && state.units[current.targetId];
    if (!current || !before || !after) continue;
    const own = rolled.get(current.attackSequence)!;
    if (explodes(event, before)) {
      own.exploded = true;
      current = undefined;
      continue;
    }
    // Few attacks name who did the damage.
    const source =
      event.type === GameEventType.DamageApplied
        ? (event.payload as IDamageAppliedPayload).sourceUnitId
        : undefined;
    if (source !== undefined && source !== current.attackerId) continue;
    for (const at of changedBy(event, before)) {
      const lost = lostBetween(
        heldDamageValues(before),
        heldDamageValues(after),
        at,
      );
      own.events.add(event.sequence);
      const sum = own.losses.get(at) ?? { armor: 0, structure: 0 };
      own.losses.set(at, {
        armor: sum.armor + Math.max(0, lost.armor),
        structure: sum.structure + Math.max(0, lost.structure),
      });
    }
  }
  return rolled;
}

/** What the attack takes as last ruled: it landed on the target without it. */
function ruledLosses(
  session: IGameSession,
  attack: IAttackMade,
  { sequence, payload }: NonNullable<ReturnType<typeof lastRulingOf>>,
): Losses | IRefused {
  const without = valuesWithout(
    {
      ...session,
      events: session.events.filter((event) => event.sequence < sequence),
      currentState: replayToSequence(session, sequence - 1),
    },
    attack,
  );
  if ('refusal' in without) return without;
  const { armor, structure } = without;
  const losses: Losses = new Map();
  for (const hit of hitsOf(payload)) {
    // Locations can share their structure, so each hit is measured alone.
    const held = { armor: { ...armor }, structure: { ...structure } };
    const refused = landHit(without, hit);
    if (refused) return refused;
    losses.set(hit.location, lostBetween(held, without, hit.location));
  }
  return losses;
}

/**
 * What the attack took by location, and what hits and corrections after it did
 * inside through each of them.
 */
function lossesOf(
  session: IGameSession,
  attack: IAttackMade,
):
  | { readonly own: Losses; readonly later: Readonly<Record<string, ILater>> }
  | IRefused {
  const ruling = lastRulingOf(session.events, attack.attackSequence);
  const rolled = ruling
    ? undefined
    : rolledLosses(session, [attack]).get(attack.attackSequence);
  if (rolled?.exploded) return { refusal: EXPLODED };
  const own = ruling
    ? ruledLosses(session, attack, ruling)
    : (rolled?.losses ?? new Map<string, ILoss>());
  if ('refusal' in own) return own;

  const later: Record<string, ILater> = {};
  const lostOtherwise = new Set<string>();
  const from = ruling?.sequence ?? attack.attackSequence;
  let state = replayToSequence(session, from);
  let madeBy = from;
  for (const event of session.events) {
    if (event.sequence <= from) continue;
    if (ENDS_ATTACK.has(event.type)) madeBy = event.sequence;
    const before = state.units[attack.targetId];
    state = applyEvent(state, event);
    const after = state.units[attack.targetId];
    if (!before || !after) continue;
    const held = heldDamageValues(before);
    const left = heldDamageValues(after);
    const changed = changedBy(event, before);
    const since = rolled?.events.has(event.sequence) ? [] : changed;
    if (
      passesOn(event) &&
      since.some((at) => isHurt(own, at)) &&
      // A ruling on the later attack has put its damage where it stays.
      !lastRulingOf(session.events, madeBy)
    )
      return { refusal: PASSED_ON };
    for (const at of since) {
      const lost = lostBetween(held, left, at);
      const sum = later[at] ?? { damage: 0, structure: 0 };
      later[at] = {
        damage: sum.damage + damageInside(event, before, lost),
        structure: sum.structure + lost.structure,
      };
    }
    for (const [at, points] of Object.entries(left.structure)) {
      if (points > 0) lostOtherwise.delete(at);
      else if (
        (held.structure[at] ?? 0) > 0 &&
        !changed.some((hit) => structureLocationOf(hit) === at)
      )
        lostOtherwise.add(at);
    }
  }
  if ([...own.keys()].some((at) => lostOtherwise.has(structureLocationOf(at))))
    return { refusal: LOST_OTHERWISE };
  return { own, later };
}

/** A hit that destroyed a location, or found it gone, and hurt the next. */
function passesOn({ type, payload }: IGameEvent): boolean {
  if (type !== GameEventType.DamageApplied) return false;
  const { damage, phaseDamage, locationDestroyed } =
    payload as IDamageAppliedPayload;
  return locationDestroyed && phaseDamage !== undefined && phaseDamage < damage;
}

/** Whether these losses are in the same part of the unit, front or rear. */
const isHurt = (losses: Losses, location: string): boolean =>
  [...losses].some(
    ([at, { armor, structure }]) =>
      armor + structure > 0 &&
      structureLocationOf(at) === structureLocationOf(location),
  );

/**
 * The damage that cost this much structure. An aircraft loses half of it,
 * rounded, so there the recorded damage tells.
 */
function damageInside(
  { type, payload }: IGameEvent,
  unit: IUnitGameState,
  { armor, structure }: ILoss,
): number {
  if (kindOf(unit) !== 'aero') return structure;
  if (structure > 0 && type === GameEventType.DamageApplied)
    return (payload as IDamageAppliedPayload).damage - armor;
  return structure * 2;
}

/**
 * Whether ammunition or, on an aircraft, a gun went off. Either hurts the same
 * unit and looks like the attack's damage. On other units a critical hit
 * records no damage.
 */
function explodes(
  { type, payload }: IGameEvent,
  target: IUnitGameState,
): boolean {
  if (type === GameEventType.AmmoExplosion) return true;
  if (type !== GameEventType.CriticalHitResolved) return false;
  const { unitId, explosionDamage = 0 } = payload as {
    readonly unitId: string;
    readonly explosionDamage?: number;
  };
  return (
    kindOf(target) === 'aero' && unitId === target.id && explosionDamage > 0
  );
}

/**
 * The target's armor and structure now if the attack had missed, and the
 * locations that differ by it. Later hits that went inside through a location
 * would have met the armor this attack took, so that much structure comes back
 * in place of the armor.
 */
export function valuesWithout(
  session: IGameSession,
  attack: IAttackMade,
): (IWorkedValues & { readonly touched: readonly string[] }) | IRefused {
  const unit = session.currentState.units[attack.targetId];
  const struck = replayToSequence(session, attack.attackSequence).units[
    attack.targetId
  ];
  if (!unit || !struck) return { refusal: 'This unit is not in this battle.' };
  const losses = lossesOf(session, attack);
  if ('refusal' in losses) return losses;
  const before = heldDamageValues(struck);
  const { armor, structure } = copyOf(unit);
  const kind = kindOf(unit);
  for (const [at, loss] of losses.own) {
    const later = losses.later[at] ?? { damage: 0, structure: 0 };
    const inside = structureLocationOf(at);
    const frame = structure[inside] ?? 0;
    const plate = armor[at] ?? 0;
    // The armor this attack took would have met the later hits.
    const met = Math.min(Math.max(0, later.damage), loss.armor);
    if (kind === 'squad' && met > 0) return { refusal: KILLED_LATER };
    const rest = later.damage - met;
    const spared =
      met > 0
        ? later.structure - (kind === 'aero' ? Math.round(rest / 2) : rest)
        : 0;
    structure[inside] = Math.max(
      frame,
      Math.min(before.structure[inside] ?? 0, frame + loss.structure + spared),
    );
    armor[at] = Math.max(
      plate,
      Math.min(before.armor[at] ?? 0, plate + loss.armor - met),
    );
  }
  return { armor, structure, touched: [...losses.own.keys()] };
}
