/** CLI for vehicle-aero-bv-delta: checks input receipts, then writes the delta reports. */
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import type { QuantityRow, WeightRow } from './unit-numeric-construction';

import { buildDeltaReport, JavaReference } from './unit-bv-parity';
import {
  parseJsonLines,
  readCheckedReferenceInput,
} from './unit-bv-provenance';
import { ReferenceTrustMode } from './unit-bv-reference';
import { validateSourceManifest } from './unit-bv-source-manifest';
import { buildQuantityReport } from './unit-construction-quantities';
import { buildValidityReport } from './unit-construction-validity';
import { buildWeightReport } from './unit-construction-weights';
import { writeNumericAudit } from './unit-numeric-audit';
import {
  calculateSources,
  prepareConstructionValidity,
  writeDeltaReport,
} from './vehicle-aero-bv-delta';

export function main(): void {
  const arg = (name: string) => {
    const index = process.argv.indexOf(name);
    if (index < 0 || !process.argv[index + 1])
      throw new Error(`Missing ${name}`);
    return process.argv[index + 1];
  };
  const convertedFile = arg('--converted');
  const convertedBytes = fs.readFileSync(convertedFile);
  validateSourceManifest(convertedFile, convertedBytes);
  const optionalArg = (name: string): string | undefined =>
    process.argv.includes(name) ? arg(name) : undefined;
  const {
    rows: references,
    identity: referenceIdentity,
    referenceSha256,
  } = readCheckedReferenceInput(
    arg('--reference'),
    optionalArg('--reference-policy'),
    arg('--out'),
    ReferenceTrustMode.parse(optionalArg('--reference-trust')),
  );
  const includeConstruction = process.argv.includes('--construction-validity');
  const numericAudit = process.argv.includes('--numeric-audit');
  const includeWeights =
    numericAudit || process.argv.includes('--construction-weights');
  const includeQuantities =
    numericAudit || process.argv.includes('--construction-quantities');
  const converted = calculateSources(
    parseJsonLines(convertedBytes),
    path.resolve(arg('--mekfiles')),
    includeConstruction,
    includeWeights,
    includeQuantities,
    numericAudit,
  );
  const report = buildDeltaReport(
    converted,
    references.map((row) => JavaReference.parse(row)),
    undefined,
    numericAudit || process.argv.includes('--per-term'),
  );
  writeDeltaReport(report, arg('--out'));
  process.exitCode = report.ok ? 0 : 1;
  if (includeConstruction) {
    const { rows, ...summary } = buildValidityReport(converted, references);
    const out = arg('--out');
    fs.writeFileSync(
      path.join(out, 'construction-validity-report.json'),
      JSON.stringify(summary, null, 2) + '\n',
    );
    fs.writeFileSync(
      path.join(out, 'construction-validity-rows.jsonl'),
      rows.map((row) => JSON.stringify(row)).join('\n') + '\n',
    );
    if (!summary.ok) process.exitCode = 1;
  }
  const out = arg('--out');
  if (!includeWeights && !includeQuantities) return;
  const sha256 = (bytes: Buffer) =>
    createHash('sha256').update(bytes).digest('hex');
  const extraFile = optionalArg('--weight-terms-extra');
  const extraBytes = extraFile ? fs.readFileSync(extraFile) : undefined;
  const extra = extraBytes ? parseJsonLines(extraBytes) : [];
  const extraInputSha256 = extraBytes ? sha256(extraBytes) : null;
  let weights: WeightRow[] | undefined;
  let quantities: QuantityRow[] | undefined;
  if (includeWeights) {
    const { rows, ...summary } = buildWeightReport(
      converted,
      references,
      undefined,
      extra,
    );
    if (numericAudit) weights = rows;
    fs.writeFileSync(
      path.join(out, 'construction-weight-report.json'),
      JSON.stringify(
        {
          ...summary,
          referenceSha256,
          extraInputSha256,
        },
        null,
        2,
      ) + '\n',
    );
    fs.writeFileSync(
      path.join(out, 'construction-weight-rows.jsonl'),
      rows.map((row) => JSON.stringify(row)).join('\n') + '\n',
    );
    if (!summary.ok) process.exitCode = 1;
  }
  if (includeQuantities) {
    const { rows, ...summary } = buildQuantityReport(
      converted,
      references,
      undefined,
      undefined,
      extra,
      referenceIdentity,
    );
    if (numericAudit) quantities = rows;
    fs.writeFileSync(
      path.join(out, 'construction-quantity-report.json'),
      JSON.stringify(
        {
          ...summary,
          referenceSha256,
          extraInputSha256,
        },
        null,
        2,
      ) + '\n',
    );
    fs.writeFileSync(
      path.join(out, 'construction-quantity-rows.jsonl'),
      rows.map((row) => JSON.stringify(row)).join('\n') + '\n',
    );
    if (!summary.ok) process.exitCode = 1;
  }
  if (numericAudit) {
    if (
      !weights ||
      !quantities ||
      converted.length !== report.rows.length ||
      references.length !== report.rows.length
    )
      throw new Error(
        'Numeric audit needs one verified capture per source and reference',
      );
    const audit = writeNumericAudit(
      {
        battleValues: report.rows,
        weights,
        quantities,
        provenance: {
          referenceIdentity: referenceIdentity ?? null,
          referenceSha256,
          extraInputSha256,
          convertedSha256: sha256(convertedBytes),
        },
      },
      out,
    );
    if (!audit.ok) process.exitCode = 1;
  }
}

if (require.main === module) {
  prepareConstructionValidity()
    .then(() => main())
    .catch((error: unknown) => {
      process.stderr.write(String(error) + '\n');
      process.exitCode = 1;
    });
}
