/** External input/reference evidence; these checks precede BV calculation. */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';

import {
  buildReferenceTrustReport,
  ReferenceTrustMode,
  type IReferenceMismatch,
  type IReferenceTrustReport,
  type IReferenceTrustMode,
} from './unit-bv-reference';

const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const digest = z.string().regex(/^[a-f0-9]{64}$/);

export const parseJsonLines = (bytes: Buffer): unknown[] =>
  bytes
    .toString('utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as unknown);

export const readJsonLines = (file: string): unknown[] =>
  parseJsonLines(fs.readFileSync(file));

const ReferenceIdentity = z.object({
  megamekCommit: z.string().regex(/^[a-f0-9]{40}$/),
  verifierConfigSha256: digest,
});
export type IReferenceIdentity = z.infer<typeof ReferenceIdentity>;
interface ITrustedReferences {
  rows: unknown[];
  identity: IReferenceIdentity | undefined;
}

/** A separately approved policy must never be inferred from the supplied oracle. */
export function readTrustedReferences(
  reference: string,
  policyFile: string | undefined,
  out: string,
  mode: IReferenceTrustMode | undefined,
  includeIdentity: true,
): ITrustedReferences;
export function readTrustedReferences(
  reference: string,
  policyFile: string | undefined,
  out: string,
  mode?: IReferenceTrustMode,
): unknown[];
export function readTrustedReferences(
  reference: string,
  policyFile: string | undefined,
  out: string,
  mode?: IReferenceTrustMode,
  includeIdentity = false,
): unknown[] | ITrustedReferences {
  const { rows, identity } = readCheckedReferenceInput(
    reference,
    policyFile,
    out,
    mode,
  );
  return includeIdentity ? { rows, identity } : rows;
}

/** Report the digest of the bytes actually decoded and trust-checked in this run. */
export function readCheckedReferenceInput(
  reference: string,
  policyFile: string | undefined,
  out: string,
  mode?: IReferenceTrustMode,
): ITrustedReferences & { referenceSha256: string } {
  const trustMode = ReferenceTrustMode.parse(mode);
  const failures: IReferenceMismatch[] = [];
  const read = (file: string | undefined, field: string): Buffer => {
    try {
      if (file === undefined)
        throw new Error('No independently approved policy supplied');
      return fs.readFileSync(file);
    } catch (error) {
      failures.push({
        field,
        expected: 'readable evidence',
        actual: null,
        reason: String(error),
      });
      return Buffer.alloc(0);
    }
  };
  const bytes = read(reference, 'reference');
  const receipt = read(reference + '.provenance.json', 'referenceProvenance');
  const policy = read(policyFile, 'expectedReference');
  const decode = (input: Buffer, field: string, jsonLines = false): unknown => {
    try {
      return jsonLines
        ? parseJsonLines(input)
        : (JSON.parse(input.toString('utf8')) as unknown);
    } catch (error) {
      failures.push({
        field,
        expected: 'valid JSON evidence',
        actual: null,
        reason: String(error),
      });
      return undefined;
    }
  };
  const rows = decode(bytes, 'reference', true);
  const actual = decode(receipt, 'referenceProvenance');
  const expected = decode(policy, 'expectedReference');
  const references: unknown[] = Array.isArray(rows) ? rows : [];
  const report: IReferenceTrustReport = failures.length
    ? { ok: false, referenceSha256: hash(bytes), mismatches: failures }
    : buildReferenceTrustReport(references, expected, actual, hash(bytes));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(
    path.join(out, 'reference-provenance-report.json'),
    JSON.stringify(
      {
        ...report,
        mode: trustMode,
        expectedPolicySha256: hash(policy),
        provenanceSha256: hash(receipt),
      },
      null,
      2,
    ) + '\n',
  );
  if (!report.ok) {
    process.stderr.write(
      `Reference provenance violations (${trustMode}): ${JSON.stringify(report.mismatches)}\n`,
    );
    if (trustMode === 'blocking')
      throw new Error(
        `Reference provenance rejected: ${report.mismatches.map((issue) => issue.field).join(', ')}`,
      );
  }
  // Report-only changes trust enforcement, not ordinary reference input validity.
  if (failures.some((issue) => issue.field === 'reference'))
    throw new Error('Reference input could not be read or decoded');
  const identity = z.object({ runtime: ReferenceIdentity }).safeParse(actual);
  // report.ok binds this receipt to the exact reference bytes and independent
  // policy. Report-only violations must never authorize an exclusion.
  return {
    rows: references,
    referenceSha256: report.referenceSha256,
    identity: report.ok && identity.success ? identity.data.runtime : undefined,
  };
}
