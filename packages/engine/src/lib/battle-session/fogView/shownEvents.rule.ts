/**
 * How a row of the fog event table is read. A row names the units a payload
 * speaks of (its roles) and, for each field, what the audience must know of
 * them to read it. Whatever a row does not list is left out.
 */
import { FOG_DETAILS, type FogDetail } from '@/types/gameplay/FogView';

import type { IFogEventAudience } from './stateView';

/** `open` needs nothing, `owner` needs the unit to be the audience's own. */
export type Step = 'open' | FogDetail | 'owner';

/** A field about several units: every listed step must be reached. */
export type Gate = Readonly<Record<string, Step>>;

/** A step on the first role, a gate, or a cut of the value (undefined: out). */
export type Field = Step | Gate | ((value: unknown, cut: ICut) => unknown);

export type Fields = Readonly<Record<string, Field>>;

export interface IRule {
  /** Role name to payload key. The first is the unit it happened to. */
  readonly roles: Readonly<Record<string, string>>;
  /** Whether the audience is told of the record at all. */
  readonly when: (cut: ICut) => boolean;
  readonly fields: Fields;
  /** Whether a unit left the map with this: it was in sight until it did. */
  readonly leaves?: (payload: Readonly<Record<string, unknown>>) => boolean;
}

export interface ICut {
  readonly audience: IFogEventAudience;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly subject: string | undefined;
  readonly ids: Readonly<Record<string, unknown>>;
  /** Whether the audience has reached `step` for the unit with this id. */
  knows(id: unknown, step?: Step): boolean;
  reads(role: string | undefined, step: Step): boolean;
}

export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** An enemy unit out of sight reaches no step, however well it is known. */
function reaches(
  audience: IFogEventAudience,
  id: unknown,
  step: Step,
): boolean {
  if (step === 'open') return true;
  if (typeof id !== 'string') return false;
  if (audience.owns(id)) return true;
  if (step === 'owner' || !audience.sees(id)) return false;
  const detail = audience.detail(id);
  return (
    detail !== null && FOG_DETAILS.indexOf(detail) >= FOG_DETAILS.indexOf(step)
  );
}

function kept(field: Field, value: unknown, cut: ICut): unknown {
  if (typeof field === 'function') return field(value, cut);
  const passes =
    typeof field === 'string'
      ? cut.reads(cut.subject, field)
      : Object.entries(field).every(([role, step]) => cut.reads(role, step));
  return passes ? value : undefined;
}

/** A cut copy of `value`, or undefined if the audience is told nothing. */
export function cutRecord(
  rule: IRule,
  value: unknown,
  audience: IFogEventAudience,
  parent?: ICut,
): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const viewer: IFogEventAudience = rule.leaves?.(value)
    ? { ...audience, sees: (id) => audience.sees(id) || audience.saw(id) }
    : audience;
  const ids: Record<string, unknown> = { ...parent?.ids };
  for (const [role, key] of Object.entries(rule.roles)) ids[role] = value[key];
  const knows = (id: unknown, step: Step = 'contact'): boolean =>
    reaches(viewer, id, step);
  const cut: ICut = {
    audience: viewer,
    payload: value,
    subject: Object.keys(rule.roles)[0] ?? parent?.subject,
    ids,
    knows,
    reads: (role, step) =>
      knows(role === undefined ? undefined : ids[role], step),
  };
  if (!rule.when(cut)) return undefined;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, held]) => {
      const field = Object.hasOwn(rule.fields, key)
        ? rule.fields[key]
        : undefined;
      if (held === undefined || field === undefined) return [];
      const shown = kept(field, held, cut);
      return shown === undefined ? [] : [[key, shown]];
    }),
  );
}

/** Told when the first role reaches `step`. */
export function subjectRule(
  roles: IRule['roles'],
  step: Step,
  fields: Fields,
): IRule {
  const [first] = Object.keys(roles);
  return { roles, when: (cut) => cut.reads(first, step), fields };
}

/**
 * `rolls`: never told. The first event of a command carries every die thrown
 * for it, so also those of units out of sight.
 */
export const COMMAND_DICE: Field = () => undefined;

export const UNIT = { unit: 'unitId' } as const;

/** Something that happened to `unitId`. */
export function unitRule(fields: Fields, step: Step = 'contact'): IRule {
  return subjectRule(UNIT, step, fields);
}

/** An order or a plan: the owner's alone. */
export function orderRule(fields: Fields, roles: IRule['roles'] = UNIT): IRule {
  return subjectRule(roles, 'owner', fields);
}

/** Told when any of the units involved is the audience's own or in sight. */
export function partyRule(roles: IRule['roles'], fields: Fields): IRule {
  const names = Object.keys(roles);
  return {
    roles,
    when: (cut) => names.some((role) => cut.reads(role, 'contact')),
    fields,
  };
}

export function publicRule(fields: Fields): IRule {
  return { roles: {}, when: () => true, fields };
}

/** A nested record, cut by its own row. */
export function one(rule: IRule): Field {
  return (value, cut) => cutRecord(rule, value, cut.audience, cut);
}

/** A list of records; those with nothing left drop out, as does no list. */
export function each(rule: IRule): Field {
  return (value, cut) => {
    if (!Array.isArray(value)) return undefined;
    const items = value.flatMap((item) => {
      const shown = cutRecord(rule, item, cut.audience, cut);
      return shown && Object.keys(shown).length > 0 ? [shown] : [];
    });
    return items.length > 0 ? items : undefined;
  };
}

/** The ids of a list that are own or in sight; no list if none is. */
export const unitsInSight = (value: unknown, cut: ICut): unknown => {
  if (!Array.isArray(value)) return undefined;
  const shown = value.filter((id) => cut.knows(id));
  return shown.length > 0 ? shown : undefined;
};

/** A unit id that may also be null for "no unit". */
export const unitInSightOrNone: Field = (value, cut) =>
  value === null || cut.knows(value) ? value : undefined;
