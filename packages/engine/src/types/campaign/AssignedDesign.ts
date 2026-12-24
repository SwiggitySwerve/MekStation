import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import type { IRosterUnitProjection } from './RosterUnitProjection';

import { parseRosterUnitSource } from './RosterUnitSource';

/** Identity asserted by a consumer, checked against the server's assignment. */
export type AssignedDesignUnit = Pick<
  IRosterUnitProjection,
  'unitId' | 'unitRef' | 'unitSource' | 'sourceVersion'
>;

/**
 * What a reader is asked for. With the digest a battle recorded, a design the
 * unit has since been refitted out of is still found; without it, only the
 * unit's present design is.
 */
export type AssignedDesignRequest = AssignedDesignUnit & {
  readonly digest?: string;
};

/** Browser match metadata, outside GameCreated and its historical schemas. */
export interface IAssignedCatalogUnit {
  readonly sessionUnitId: string;
  readonly unit: AssignedDesignUnit;
  readonly digest: string;
}

/** Only an unbound unit is eligible for legacy resolution. */
export type AssignedDesignResult =
  | {
      readonly kind: 'bound';
      readonly unitSource: 'canonical';
      readonly design: IFullUnit;
      readonly digest: string;
    }
  | {
      readonly kind: 'bound';
      readonly unitSource: 'custom';
      readonly design: Record<string, unknown>;
      readonly digest: string;
    }
  | { readonly kind: 'unbound' }
  | { readonly kind: 'refused'; readonly message: string };

/** A roster unit's identity as callers hold it; the source may be unparsed. */
export interface IAssignedDesignSubject {
  readonly unitId: string;
  readonly unitRef?: string;
  readonly unitSource?: unknown;
  readonly sourceVersion?: number;
}

export function sameAssignedDesignIdentity(
  read: AssignedDesignUnit,
  unit: IAssignedDesignSubject,
): boolean {
  const readSource = parseRosterUnitSource(read.unitSource);
  const unitSource = parseRosterUnitSource(unit.unitSource);
  return (
    readSource.kind !== 'invalid' &&
    unitSource.kind !== 'invalid' &&
    readSource.source === unitSource.source &&
    read.unitId === unit.unitId &&
    read.unitRef === unit.unitRef &&
    read.sourceVersion === unit.sourceVersion
  );
}
