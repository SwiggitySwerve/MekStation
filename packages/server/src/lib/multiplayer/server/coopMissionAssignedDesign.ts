import type {
  IMatchCoopMission,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  AssignedDesignRequest,
  AssignedDesignResult,
  AssignedDesignUnit,
  IAssignedCatalogUnit,
} from '@/types/campaign/AssignedDesign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';

export type BoundAssignedDesign = Extract<
  AssignedDesignResult,
  { kind: 'bound' }
>;
export type BoundCatalogDesign = Extract<
  BoundAssignedDesign,
  { unitSource: 'canonical' }
>;

/** Bound player units by unit id. A unit absent here is explicitly unbound. */
export type CoopBoundDesigns = ReadonlyMap<string, BoundAssignedDesign>;

export type CoopAssignedDesignResult =
  | { readonly kind: 'read'; readonly bound: CoopBoundDesigns }
  | {
      readonly kind: 'refused';
      /** `unit-ref`: the request names another design than the roster. */
      readonly reason: 'unit-ref' | 'assignment';
      readonly unitId: string;
      readonly message: string;
    };

type ReadAssigned = (
  campaignId: string,
  unit: AssignedDesignRequest,
) => AssignedDesignResult;

function assignedIdentity(stored: IRosterUnitProjection): AssignedDesignUnit {
  return {
    unitId: stored.unitId,
    ...(stored.unitRef === undefined ? {} : { unitRef: stored.unitRef }),
    ...(stored.unitSource === undefined
      ? {}
      : { unitSource: stored.unitSource }),
    // Built-in roster versions are placeholders, never revision evidence.
    ...(stored.unitSource !== 'custom' || stored.sourceVersion === undefined
      ? {}
      : { sourceVersion: stored.sourceVersion }),
  };
}

/**
 * WHAT: the stored assignment of each deploying player unit, selected by
 * the server-persisted roster only.
 * WHY: a bound unit launches from the server's copy, which survives library
 * deletion and catalog edits. A refused assignment stops admission; only an
 * unbound unit continues to the legacy library or catalog read.
 */
export function readCoopAssignedDesigns(
  campaignId: string,
  playerUnits: readonly IMatchUnitBootstrapEntry[],
  storedUnits: readonly IRosterUnitProjection[],
  read: ReadAssigned = readAssignedDesign,
): CoopAssignedDesignResult {
  const bound = new Map<string, BoundAssignedDesign>();
  for (const unit of playerUnits) {
    const matches = storedUnits.filter((entry) => entry.unitId === unit.unitId);
    const [stored, ...others] = matches;
    if (
      !stored ||
      others.length > 0 ||
      (stored.unitSource === 'custom' && stored.unitRef !== unit.unitRef)
    ) {
      return {
        kind: 'refused',
        reason: 'unit-ref',
        unitId: unit.unitId,
        message: `Deploying unit ${unit.unitId} does not match its campaign design.`,
      };
    }
    const result = read(campaignId, assignedIdentity(stored));
    if (result.kind === 'refused') {
      return {
        kind: 'refused',
        reason: 'assignment',
        unitId: unit.unitId,
        message: result.message,
      };
    }
    if (result.kind === 'unbound') continue;
    if (unit.unitRef !== stored.unitRef) {
      return {
        kind: 'refused',
        reason: 'unit-ref',
        unitId: unit.unitId,
        message: `Deploying unit ${unit.unitId} does not match its campaign design.`,
      };
    }
    bound.set(unit.unitId, result);
  }
  return { kind: 'read', bound };
}

/** Same bound units with the same verified copies (identity and bytes). */
export function sameCoopBoundDesigns(
  left: CoopBoundDesigns,
  right: CoopBoundDesigns,
): boolean {
  return (
    left.size === right.size &&
    Array.from(left).every(([unitId, design]) => {
      const other = right.get(unitId);
      return (
        other !== undefined &&
        other.unitSource === design.unitSource &&
        other.digest === design.digest
      );
    })
  );
}

/**
 * Match metadata for each bound player built-in: roster identity and copy
 * digest, never construction. Custom units recover from the snapshot
 * GameCreated records, so they are not listed. Absent when none are bound.
 */
export function assignedCatalogUnitsFor(
  bound: CoopBoundDesigns,
  storedUnits: readonly IRosterUnitProjection[],
): readonly IAssignedCatalogUnit[] | undefined {
  const units: IAssignedCatalogUnit[] = [];
  for (const [unitId, design] of bound) {
    if (design.unitSource !== 'canonical') continue;
    const stored = storedUnits.find((entry) => entry.unitId === unitId);
    if (!stored) throw new Error(`Bound unit ${unitId} left the roster.`);
    units.push({
      sessionUnitId: unitId,
      unit: assignedIdentity(stored),
      digest: design.digest,
    });
  }
  return units.length === 0 ? undefined : units;
}

export class AssignedCatalogRecoveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssignedCatalogRecoveryError';
  }
}

const DIGEST = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRecordedUnit(value: unknown): value is IAssignedCatalogUnit {
  if (!isRecord(value) || !isRecord(value.unit)) return false;
  const { sessionUnitId, digest, unit } = value;
  return (
    typeof sessionUnitId === 'string' &&
    typeof digest === 'string' &&
    DIGEST.test(digest) &&
    unit.unitId === sessionUnitId &&
    typeof unit.unitRef === 'string' &&
    unit.unitRef.length > 0 &&
    (unit.unitSource === undefined || unit.unitSource === 'canonical') &&
    unit.sourceVersion === undefined
  );
}

/**
 * WHAT: the assigned copy of each built-in the match metadata lists, by
 * session unit id, each read again and matched to its recorded digest.
 * WHY: recovery and rewind must rebuild a bound built-in from what it
 * launched with, also when the unit has been refitted since. A missing,
 * changed, duplicated or malformed record refuses: only a design with the
 * recorded digest will do. A match
 * recorded without the list returns an empty map: the historical path.
 */
export function readRecordedCatalogDesigns(
  mission: Pick<IMatchCoopMission, 'campaignId' | 'assignedCatalogUnits'>,
  sessionUnitRefs: ReadonlyMap<string, string>,
  read: ReadAssigned = readAssignedDesign,
): ReadonlyMap<string, BoundCatalogDesign> {
  const recorded: unknown = mission.assignedCatalogUnits;
  const designs = new Map<string, BoundCatalogDesign>();
  if (recorded === undefined) return designs;
  if (!Array.isArray(recorded)) {
    throw new AssignedCatalogRecoveryError(
      'Recorded built-in assignments are malformed.',
    );
  }
  for (const entry of recorded) {
    if (!isRecordedUnit(entry) || designs.has(entry.sessionUnitId)) {
      throw new AssignedCatalogRecoveryError(
        'Recorded built-in assignments are malformed or duplicated.',
      );
    }
    const { sessionUnitId, unit, digest } = entry;
    if (sessionUnitRefs.get(sessionUnitId) !== unit.unitRef) {
      throw new AssignedCatalogRecoveryError(
        `Recorded built-in ${sessionUnitId} does not match the match roster.`,
      );
    }
    const result = read(mission.campaignId, { ...unit, digest });
    if (
      result.kind !== 'bound' ||
      result.unitSource !== 'canonical' ||
      result.digest !== digest
    ) {
      throw new AssignedCatalogRecoveryError(
        result.kind === 'refused'
          ? result.message
          : `Assigned design for ${sessionUnitId} is missing or changed.`,
      );
    }
    designs.set(sessionUnitId, result);
  }
  return designs;
}
