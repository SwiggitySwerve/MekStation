/**
 * Deterministic resolver for the historical D3 settings acceptance receipt
 * (`unit-construction-settings-acceptance.json`, preserved byte-for-byte) plus
 * explicit revocation amendments (`unit-construction-settings-acceptance-amendments.json`).
 *
 * Amendments may ONLY revoke historical inapplicable exclusions and promote
 * those exact cells to mandatory measured comparisons. They never add waivers
 * or alter the preserved historical receipt.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

import amendmentsData from './unit-construction-settings-acceptance-amendments.json';
import acceptanceData from './unit-construction-settings-acceptance.json';

export interface ID3CellTriple {
  readonly family: string;
  readonly verifierClass: string;
  readonly key: string;
}

export interface ID3HistoricalAcceptance {
  readonly ruling: {
    readonly date: string;
    readonly source: string;
    readonly section: string;
    readonly citation: string;
  };
  readonly reference: {
    readonly megamekCommit: string;
    readonly verifierConfigSha256: string;
    readonly referenceSha256: string;
    readonly sidecar: string;
    readonly sidecarSha256: string;
  };
  readonly source: {
    readonly report: string;
    readonly reportSha256: string;
  };
  readonly cells: readonly ID3CellTriple[];
}

export interface ID3AmendedCell extends ID3CellTriple {
  readonly javaSite: string;
}

export interface ID3AmendmentEntry {
  readonly id: string;
  readonly date: string;
  readonly decision: string;
  readonly action: 'revoke-inapplicable-exclusion';
  readonly rationale: string;
  readonly cells: readonly ID3AmendedCell[];
}

export interface ID3AmendmentRecord {
  readonly baseAcceptance: {
    readonly file: string;
    readonly sha256: string;
    readonly cellCount: number;
    readonly rulingDate: string;
  };
  readonly reference: {
    readonly megamekCommit: string;
    readonly verifierConfigSha256: string;
  };
  readonly amendments: readonly ID3AmendmentEntry[];
}

export interface IResolvedD3Acceptance {
  readonly reference: {
    readonly megamekCommit: string;
    readonly verifierConfigSha256: string;
  };
  readonly historicalSha256: string;
  readonly historicalCellCount: number;
  readonly effectiveCellCount: number;
  readonly amendedCellCount: number;
  readonly effectiveAcceptedCells: ReadonlySet<string>;
  readonly amendedMandatoryCells: ReadonlySet<string>;
}

export const d3CellKey = ({
  family,
  verifierClass,
  key,
}: ID3CellTriple): string => JSON.stringify([family, verifierClass, key]);

export function resolveD3Acceptance(
  base: ID3HistoricalAcceptance,
  baseSha256: string,
  record: ID3AmendmentRecord,
): IResolvedD3Acceptance {
  if (baseSha256.toLowerCase() !== record.baseAcceptance.sha256.toLowerCase()) {
    throw new Error(
      `D3 acceptance base SHA256 mismatch: expected ${record.baseAcceptance.sha256}, got ${baseSha256}`,
    );
  }
  if (base.ruling.date !== record.baseAcceptance.rulingDate) {
    throw new Error(
      `D3 acceptance base ruling date mismatch: expected ${record.baseAcceptance.rulingDate}, got ${base.ruling.date}`,
    );
  }
  const historical = new Set(base.cells.map(d3CellKey));
  if (
    base.cells.length !== record.baseAcceptance.cellCount ||
    historical.size !== record.baseAcceptance.cellCount
  ) {
    throw new Error(
      `D3 acceptance base must contain ${record.baseAcceptance.cellCount} unique cells (got ${base.cells.length}, unique ${historical.size})`,
    );
  }
  if (
    record.reference.megamekCommit !== base.reference.megamekCommit ||
    record.reference.verifierConfigSha256 !==
      base.reference.verifierConfigSha256
  ) {
    throw new Error(
      'D3 amendment reference identity does not match historical acceptance reference identity',
    );
  }

  const amendedMandatoryCells = new Set<string>();
  const effectiveAcceptedCells = new Set<string>(historical);

  for (const amendment of record.amendments) {
    if (amendment.action !== 'revoke-inapplicable-exclusion') {
      throw new Error(
        `Unsupported D3 amendment action "${String(amendment.action)}": only "revoke-inapplicable-exclusion" is allowed`,
      );
    }
    if (
      !amendment.id.trim() ||
      !amendment.date.trim() ||
      !amendment.decision.trim() ||
      !amendment.rationale.trim()
    ) {
      throw new Error(
        `D3 amendment "${amendment.id || '<unnamed>'}" is missing required metadata`,
      );
    }
    for (const cell of amendment.cells) {
      if (!cell.javaSite.trim()) {
        throw new Error(
          `D3 amendment "${amendment.id}" cell ${cell.family}/${cell.verifierClass} ${cell.key} is missing javaSite`,
        );
      }
      const key = d3CellKey(cell);
      if (!historical.has(key)) {
        throw new Error(
          `D3 amendment "${amendment.id}" cell ${cell.family}/${cell.verifierClass} ${cell.key} is not in the historical acceptance`,
        );
      }
      if (amendedMandatoryCells.has(key)) {
        throw new Error(
          `D3 amendment "${amendment.id}" contains duplicate revocation for ${cell.family}/${cell.verifierClass} ${cell.key}`,
        );
      }
      amendedMandatoryCells.add(key);
      effectiveAcceptedCells.delete(key);
    }
  }

  return {
    reference: {
      megamekCommit: base.reference.megamekCommit,
      verifierConfigSha256: base.reference.verifierConfigSha256,
    },
    historicalSha256: baseSha256.toLowerCase(),
    historicalCellCount: historical.size,
    effectiveCellCount: effectiveAcceptedCells.size,
    amendedCellCount: amendedMandatoryCells.size,
    effectiveAcceptedCells,
    amendedMandatoryCells,
  };
}

const historicalAcceptanceBytes = fs.readFileSync(
  path.join(__dirname, 'unit-construction-settings-acceptance.json'),
);
const historicalAcceptanceSha256 = createHash('sha256')
  .update(historicalAcceptanceBytes)
  .digest('hex');

export const D3_ACCEPTANCE: IResolvedD3Acceptance = resolveD3Acceptance(
  acceptanceData as ID3HistoricalAcceptance,
  historicalAcceptanceSha256,
  amendmentsData as ID3AmendmentRecord,
);
