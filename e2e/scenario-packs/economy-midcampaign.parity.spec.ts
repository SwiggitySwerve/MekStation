/**
 * economy-midcampaign parity spec (tasks 5.1/5.2) — loads the fast-forward
 * economy pilot pack (genesis: `fast-forward:economy-midcampaign`, W3
 * `fastForwardCampaign()` dump, task 5.0 gate) via `loadCampaignPack` and
 * hard-asserts the invariant summary recorded at mint (design D9's fast-
 * forward parity binding): the route-rendered finances surface agrees with
 * the balance and mixed transaction-type ledger the mint captured. Blocking
 * `expect`s only — no capture-tolerant findings, no `@smoke` tag (spec:
 * Parity Binding).
 */

import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

import { loadCampaignPack } from '../helpers/scenarioPackLoading';

const readPackFile = (name: string) =>
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'e2e/scenario-packs/campaign', name),
      'utf8',
    ),
  );

test.describe(
  'scenario pack parity: economy-midcampaign',
  { tag: ['@subsystem:economy'] },
  () => {
    test('the finances surface agrees with the mint-time invariant summary: balance, transaction-type presence, contract status', async ({
      page,
    }, testInfo) => {
      await loadCampaignPack(page, 'economy-midcampaign', {
        workerIndex: testInfo.workerIndex,
      });

      await expect(page.getByTestId('page-title')).toBeVisible({
        timeout: 20_000,
      });

      // What the pack recorded when it was made: the balance after the
      // contract's payment and the daily salaries.
      const { balance, transactions } = readPackFile(
        'economy-midcampaign.campaign.json',
      ).body.finances;
      const { contractStatuses } = readPackFile(
        'economy-midcampaign.provenance.json',
      ).invariantSummary;
      await expect(page.getByTestId('finances-balance')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('finances-balance')).toContainText(
        `${balance.toLocaleString('en-US', { minimumFractionDigits: 2 })} C-bills`,
      );

      // Its ledger: salaries paid and the contract's payment received.
      const ledger = page.getByTestId('finances-ledger');
      await expect(ledger).toBeVisible({ timeout: 20_000 });
      const rows = page.locator('[data-testid^="ledger-row-"]');
      await expect(rows).toHaveCount(transactions.length);
      await expect(ledger).toContainText('Income');
      await expect(ledger).toContainText('Expense');

      // The payment names how the contract ended.
      await expect(ledger).toContainText(`(${contractStatuses[0].status})`);
    });
  },
);
