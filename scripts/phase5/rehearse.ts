/**
 * Offline campaign cutover. Read one request from stdin so credentials
 * stay out of command lines, receipts and the public proof.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { z } from 'zod';

import { readRehearsalInput } from '@/services/persistence/cutover/rehearsal/rehearsalSources';
import { rehearseCutover } from '@/services/persistence/cutover/rehearsal/rehearseCutover';
import { SqliteCopyError } from '@/services/persistence/cutover/sqlite';
import { checkCopyPath } from '@/services/persistence/cutover/sqlite/sqliteCopyPaths';

import { verifyBrowserCopy } from './browser';

const request = z.strictObject({
  copies: z.unknown(),
  owners: z
    .array(
      z.strictObject({
        campaignId: z.string().min(1),
        credential: z.string().min(1),
      }),
    )
    .default([]),
});

let step = 'input';
async function main() {
  if (process.argv.length !== 2 || process.stdin.isTTY)
    throw new Error('stdin required');
  const { copies, owners } = request.parse(
    JSON.parse(await text(process.stdin)),
  );
  const input = readRehearsalInput(copies);
  const access = new Map(owners.map((owner) => [owner.campaignId, owner]));
  if (access.size !== owners.length) throw new Error('duplicate campaign');
  step = 'copy verification and conversion';
  const { report, paths } = await rehearseCutover(input, {
    getAccess: (id) => access.get(id),
    verifyBrowserCopy: (snapshot) => {
      step = 'browser restore';
      return verifyBrowserCopy(snapshot).then((result) => {
        step = 'copy verification and conversion';
        return result;
      });
    },
  });
  step = 'report';
  const path = join(paths.attempt, 'report.json');
  checkCopyPath(path, 'file', true);
  await writeFile(path, JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  });
  process.stdout.write(
    JSON.stringify({
      report: path,
      proofHash: report.proofHash,
      backupHash: report.backupHash,
      clean: report.clean,
      activationReady: report.activationReady,
      blockers: report.blockers.length,
      awaitingReview: report.reviewRequired.length,
    }) + '\n',
  );
  if (!report.clean) process.exitCode = 2;
  else if (!report.activationReady) process.exitCode = 3;
}

void main().catch((error: unknown) => {
  // Parser and storage error text can include private values from the input.
  const code = error instanceof SqliteCopyError ? ' (' + error.code + ')' : '';
  process.stderr.write(
    'Cutover rehearsal stopped during ' +
      step +
      code +
      '. No activation was performed.\n',
  );
  process.exitCode = 1;
});
