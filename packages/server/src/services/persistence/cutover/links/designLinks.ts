/**
 * Library designs, their saved versions, and each campaign unit's frozen
 * construction. The construction owner verifies its own digest and
 * assignment pair; the assigned-construction resolver rebuilds the bytes a
 * custom revision would give today, so a frozen copy can be compared with
 * its library version without copying either body into the report.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import { readVerifiedAssignment } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { resolveAssignedConstruction } from '@/services/campaignPersistence/resolveAssignedConstruction';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import { sha256Hex } from '../sqlite/sqliteCanonical';
import { indexBy, type SqliteLinkCollector } from './sqliteLinkCollector';
import {
  integer,
  type ISqliteLinkRow,
  type SqliteLinkReader,
  text,
  textSha256,
} from './sqliteLinkReader';
import {
  ConstructionLibraryState,
  type IConstructionIdentity,
  type IDesignIdentity,
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
} from './sqliteLinkTypes';

/** The custom library id a reference names, or null for a catalog design. */
export function customDesignId(unitRef: string): string | null {
  try {
    return isCustomCombatReference(unitRef)
      ? parseUnitReference(unitRef).id
      : null;
  } catch {
    return null;
  }
}

export interface IDesignIndex {
  readonly designs: Map<string, ISqliteLinkRow[]>;
  readonly versions: Map<string, ISqliteLinkRow[]>;
}

export const versionKey = (designId: string, version: number): string =>
  JSON.stringify([designId, version]);

export function scanDesigns(
  reader: SqliteLinkReader,
  out: SqliteLinkCollector,
): { index: IDesignIndex; identities: IDesignIdentity[] } {
  const designRows = reader.table('custom_units').rows;
  const versionRows = reader.table('unit_versions').rows;
  const versions = indexBy(versionRows, (row) => {
    const id = text(row.cells.unit_id);
    const version = integer(row.cells.version);
    return id === null || version === null ? null : versionKey(id, version);
  });
  const byDesign = indexBy(versionRows, (row) => text(row.cells.unit_id));
  const identities: IDesignIdentity[] = [];
  for (const row of designRows) {
    const designId = text(row.cells.id) ?? '';
    const currentVersion = integer(row.cells.current_version) ?? 0;
    const own = (byDesign.get(designId) ?? [])
      .map((version) => ({
        version: integer(version.cells.version) ?? 0,
        ref: version.ref,
        dataSha256: textSha256(version.cells.data),
      }))
      .sort((a, b) => a.version - b.version);
    identities.push({ designId, ref: row.ref, currentVersion, versions: own });
    const latest = own.at(-1)?.version ?? 0;
    if (latest !== currentVersion) {
      out.finding(
        SqliteLinkFindingCode.DesignVersionGap,
        SqliteLinkSeverity.Conflict,
        [row.ref, ...own.map((version) => version.ref)],
        `design ${designId} records current version ${currentVersion} but its newest saved version is ${latest}`,
      );
    }
  }
  return {
    index: {
      designs: indexBy(designRows, (row) => text(row.cells.id)),
      versions,
    },
    identities,
  };
}

function libraryState(
  db: Database.Database,
  index: IDesignIndex,
  identity: Omit<IConstructionIdentity, 'library' | 'ref' | 'assignmentRef'>,
  data: string,
): ConstructionLibraryState {
  const designId = customDesignId(identity.unitRef);
  if (identity.unitSource !== 'custom' || designId === null)
    return ConstructionLibraryState.CatalogNotChecked;
  if (
    identity.sourceVersion === null ||
    !index.versions.has(versionKey(designId, identity.sourceVersion))
  )
    return ConstructionLibraryState.RevisionAbsent;
  const rebuilt = resolveAssignedConstruction(db, {
    unitRef: identity.unitRef,
    unitSource: 'custom',
    sourceVersion: identity.sourceVersion,
  });
  return rebuilt === data
    ? ConstructionLibraryState.SameBytes
    : ConstructionLibraryState.Differs;
}

export function scanConstructions(
  reader: SqliteLinkReader,
  index: IDesignIndex,
  out: SqliteLinkCollector,
): IConstructionIdentity[] {
  const pairKey = (row: ISqliteLinkRow) =>
    JSON.stringify([text(row.cells.campaign_id), text(row.cells.unit_id)]);
  const copies = indexBy(
    reader.table('campaign_unit_construction').rows,
    pairKey,
  );
  const assignments = indexBy(
    reader.table('campaign_unit_assignment').rows,
    pairKey,
  );
  const identities: IConstructionIdentity[] = [];
  for (const key of [
    ...new Set([...copies.keys(), ...assignments.keys()]),
  ].sort()) {
    const copy = copies.get(key)?.[0];
    const assignment = assignments.get(key)?.[0] ?? null;
    const [campaignId, unitId] = JSON.parse(key) as [string, string];
    if (!copy) {
      out.finding(
        SqliteLinkFindingCode.ConstructionUnverified,
        SqliteLinkSeverity.Conflict,
        [assignment!.ref],
        `campaign ${campaignId} unit ${unitId} has an assignment digest without its frozen construction`,
      );
      continue;
    }
    let verified = false;
    try {
      verified =
        readVerifiedAssignment(reader.handle, campaignId, unitId) !== null;
    } catch {
      verified = false;
    }
    const data = text(copy.cells.data) ?? '';
    const base = {
      campaignId,
      unitId,
      unitRef: text(copy.cells.unit_ref) ?? '',
      unitSource: text(copy.cells.unit_source) ?? '',
      sourceVersion: integer(copy.cells.source_version),
      digest: text(copy.cells.digest) ?? '',
      verified,
      dataSha256: sha256Hex(data),
    };
    const identity: IConstructionIdentity = {
      ...base,
      ref: copy.ref,
      assignmentRef: assignment?.ref ?? null,
      library: libraryState(reader.handle, index, base, data),
    };
    identities.push(identity);
    const refs = assignment ? [copy.ref, assignment.ref] : [copy.ref];
    if (!verified) {
      out.finding(
        SqliteLinkFindingCode.ConstructionUnverified,
        SqliteLinkSeverity.Conflict,
        refs,
        `campaign ${campaignId} unit ${unitId}: the construction owner rejects the stored copy or its assignment digest`,
      );
    }
    if (identity.library === ConstructionLibraryState.Differs) {
      out.finding(
        SqliteLinkFindingCode.ConstructionDiffersFromLibrary,
        SqliteLinkSeverity.Conflict,
        refs,
        `campaign ${campaignId} unit ${unitId}: ${identity.unitRef} version ${identity.sourceVersion} no longer rebuilds the frozen bytes`,
      );
    }
    const designId = customDesignId(identity.unitRef);
    if (identity.unitSource === 'custom' && designId !== null) {
      out.link({
        kind: SqliteLinkKind.ConstructionToDesignVersion,
        from: copy.ref,
        field: 'unit_ref+source_version',
        targetId: `${designId}@${identity.sourceVersion}`,
        targets: (
          index.versions.get(
            versionKey(designId, identity.sourceVersion ?? 0),
          ) ?? []
        ).map((row) => row.ref),
        required: false,
      });
    }
  }
  return identities;
}
