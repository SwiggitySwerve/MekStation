/** CLI for vehicle-aero-bv-delta: checks input receipts, then writes the delta reports. */
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import { buildDeltaReport, JavaReference } from './unit-bv-parity';
import { readJsonLines, readTrustedReferences } from './unit-bv-provenance';
import { ReferenceTrustMode } from './unit-bv-reference';
import { validateSourceManifest } from './unit-bv-source-manifest';
import { buildQuantityReport } from './unit-construction-quantities';
import { buildValidityReport } from './unit-construction-validity';
import { buildWeightReport } from './unit-construction-weights';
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
  validateSourceManifest(convertedFile, fs.readFileSync(convertedFile));
  const optionalArg = (name: string): string | undefined =>
    process.argv.includes(name) ? arg(name) : undefined;
  const { rows: references, identity: referenceIdentity } =
    readTrustedReferences(
      arg('--reference'),
      optionalArg('--reference-policy'),
      arg('--out'),
      ReferenceTrustMode.parse(optionalArg('--reference-trust')),
      true,
    );
  const includeConstruction = process.argv.includes('--construction-validity');
  const includeWeights = process.argv.includes('--construction-weights');
  const includeQuantities = process.argv.includes('--construction-quantities');
  const converted = calculateSources(
    readJsonLines(arg('--converted')),
    path.resolve(arg('--mekfiles')),
    includeConstruction,
    includeWeights,
    includeQuantities,
  );
  const report = buildDeltaReport(
    converted,
    references.map((row) => JavaReference.parse(row)),
    undefined,
    process.argv.includes('--per-term'),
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
  if (includeWeights) {
    const extraFile = optionalArg('--weight-terms-extra');
    const sha256 = (file: string) =>
      createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const { rows, ...summary } = buildWeightReport(
      converted,
      references,
      undefined,
      extraFile ? readJsonLines(extraFile) : [],
    );
    const out = arg('--out');
    fs.writeFileSync(
      path.join(out, 'construction-weight-report.json'),
      JSON.stringify(
        {
          ...summary,
          referenceSha256: sha256(arg('--reference')),
          extraInputSha256: extraFile ? sha256(extraFile) : null,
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
    const extraFile = optionalArg('--weight-terms-extra');
    const sha256 = (file: string) =>
      createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const { rows, ...summary } = buildQuantityReport(
      converted,
      references,
      undefined,
      undefined,
      extraFile ? readJsonLines(extraFile) : [],
      referenceIdentity,
    );
    const out = arg('--out');
    fs.writeFileSync(
      path.join(out, 'construction-quantity-report.json'),
      JSON.stringify(
        {
          ...summary,
          referenceSha256: sha256(arg('--reference')),
          extraInputSha256: extraFile ? sha256(extraFile) : null,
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
}

if (require.main === module) {
  prepareConstructionValidity()
    .then(() => main())
    .catch((error: unknown) => {
      process.stderr.write(String(error) + '\n');
      process.exitCode = 1;
    });
}
