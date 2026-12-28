import type {
  IInterventionLedgerCommand,
  IInterventionLedgerPreview,
  InterventionDomain,
} from '@/types/interventions';

/** True for any non-null object, arrays included. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The string held at `key`, or undefined when `value` holds none there. */
export function readString(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const entry = value[key];
  return typeof entry === 'string' ? entry : undefined;
}

/** The object held at `key`, or undefined when `value` holds none there. */
export function readRecord(
  value: unknown,
  key: string,
): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const entry = value[key];
  return isRecord(entry) ? entry : undefined;
}

/** True when value is a string with non-whitespace content. */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** A copy of `value` without the keys whose value is undefined. */
export function definedObjectPatch<T extends object>(
  value: Partial<T>,
): Partial<T> {
  const entries = Object.entries(value).filter(
    ([, entryValue]) => entryValue !== undefined,
  );
  return Object.fromEntries(entries) as Partial<T>;
}

/** A record's projected effects, each carrying the record's id. */
export function projectedEffectsForRecord<
  T extends { readonly interventionId?: string },
>(record: {
  readonly id: string;
  readonly domainPayload?: { readonly projectedEffects: readonly T[] };
}): readonly T[] {
  if (!record.domainPayload) return [];

  return record.domainPayload.projectedEffects.map((effect) => ({
    ...effect,
    interventionId: record.id,
  }));
}

/** Why a projected effect could not be built. */
export function failure(
  code: string,
  reason: string,
  affectedRefs: readonly string[],
): {
  readonly code: string;
  readonly reason: string;
  readonly affectedRefs: readonly string[];
} {
  return { code, reason, affectedRefs };
}

/** The state ref of a whole campaign. */
export function campaignRef(campaignId: string): string {
  return `campaign:${campaignId}`;
}

/** The state ref of one campaign field; declareAffectedFamilies parses it. */
export function campaignFieldRef(campaignId: string, field: string): string {
  return `campaign:${campaignId}:${field}`;
}

/** A preview that cannot be approved, carrying its one conflict. */
export function blockedInterventionPreview(
  domain: InterventionDomain,
  command: IInterventionLedgerCommand,
  code: string,
  reason: string,
  affectedRefs: readonly string[] = command.targetRefs,
): IInterventionLedgerPreview<never, never, never> {
  return {
    domain,
    kind: command.kind,
    status: 'blocked',
    actorId: command.actorId,
    targetRefs: command.targetRefs,
    causedBy: command.causedBy,
    supersedes: command.supersedes,
    conflicts: [{ code, message: reason, affectedRefs }],
    reason,
  };
}
