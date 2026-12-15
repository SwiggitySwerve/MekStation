/**
 * Run the schema-1 rehearsal in a separate process. Only the selected
 * disposable Playwright database receives a copy. No client import of
 * server code, URL credential, browser storage seed or recorded trace.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { expect, type BrowserContext } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { changedRules } from './soloCampaign';

function conversion<T>(request: object): T {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/phase4/convertedSoloCopy.stdin.ts'],
    {
      input: JSON.stringify(request),
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, NODE_ENV: 'test' },
      timeout: 45_000,
    },
  );
  if (result.status !== 0) {
    // Never print input or arbitrary subprocess output with the browser secret.
    const message = result.stderr
      .trim()
      .split(/\r?\n/)
      .at(-1)
      ?.replace(/[a-f0-9]{64}/gi, '[omitted]');
    throw new Error(
      'Converted-copy fixture failed. ' + (message ?? result.status),
    );
  }
  const line = result.stdout.trim().split(/\r?\n/).at(-1);
  if (!line) throw new Error('Missing conversion report');
  return JSON.parse(line) as T;
}

export async function convertedCompany(
  context: BrowserContext,
): Promise<{ campaignId: string; unchanged: () => void }> {
  const selection = {
    baseId: 'mekstation',
    baseVersion: 1,
    overrides: changedRules,
  };
  const ruleChoice = conversion<{ selection: object; reviewedDigest: string }>({
    op: 'review',
    selection,
  });
  expect(ruleChoice.selection).toEqual(selection);
  expect(ruleChoice.reviewedDigest).toMatch(/^[a-f0-9]{64}$/);
  const workspaceDir = mkdtempSync(
    join(tmpdir(), 'mekstation-solo-playwright-'),
  );
  const credential = randomBytes(32).toString('hex');
  const report = conversion<{ campaignId: string; sourceSha256: string }>({
    op: 'prepare-playwright',
    workspaceDir,
    credential,
    mode: 'snapshot',
    ruleChoice,
  });
  expect(report).toMatchObject({
    mode: 'snapshot',
    repeated: false,
    rules: { revision: 1, digest: ruleChoice.reviewedDigest },
    conversion: {
      fromSchemaVersion: 1,
      toSchemaVersion: 2,
      bodyPreserved: true,
    },
    counts: {
      units: 2,
      pilots: 2,
      combatStates: 1,
      transactions: 2,
      rosterMissionRecords: 1,
    },
  });
  const { campaignId, sourceSha256 } = report;
  const file = join(workspaceDir, 'older-input', campaignId + '.schema1.json');
  const unchanged = () =>
    expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe(
      sourceSha256,
    );
  unchanged();
  await context.addCookies([
    {
      name: 'mekstation-solo',
      value: credential,
      domain: 'localhost',
      path: '/api/campaigns/' + encodeURIComponent(campaignId) + '/solo',
      httpOnly: true,
      sameSite: 'Strict',
    },
  ]);
  return { campaignId, unchanged };
}
