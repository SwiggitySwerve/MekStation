/**
 * Verify the commit itself and both sides of a lost reply. Scoped to the
 * disposable run that contains the campaign selected in the browser.
 */
import { expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import { createHash, randomBytes } from 'node:crypto';

import { playwrightDatabase } from '../../scripts/e2e/solo-copy/playwrightDatabase';
import { resolveServerDatabase } from './campaignJournalTwoProcess';
import {
  after,
  button,
  command,
  summary,
  type IDesk,
  type IBattle,
} from './soloCampaign';

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function open(desk: IDesk) {
  const path = playwrightDatabase();
  if (path !== resolveServerDatabase(desk.campaignId))
    throw new Error('Unexpected campaign database');
  return new Database(path, { fileMustExist: true });
}

export function designs(desk: IDesk): string {
  const db = open(desk);
  try {
    const rows = db
      .prepare(
        'SELECT * FROM campaign_unit_construction WHERE campaign_id=? ORDER BY unit_id',
      )
      .all(desk.campaignId);
    expect(rows).toHaveLength(desk.units.length);
    return digest(rows);
  } finally {
    db.close();
  }
}

function evidence(db: Database.Database, desk: IDesk, matchId: string) {
  const campaign = db
    .prepare('SELECT * FROM campaigns WHERE id=?')
    .get(desk.campaignId);
  const pilots = desk.pilots.map((p) =>
    db.prepare('SELECT * FROM pilots WHERE id=?').get(p.pilotId),
  );
  const receipts = db
    .prepare('SELECT receipt FROM solo_battle_receipts WHERE match_id=?')
    .all(matchId);
  const operation = db
    .prepare(
      'SELECT * FROM solo_operation_reviews WHERE campaign_id=? ORDER BY command_id',
    )
    .all(desk.campaignId);
  const journal = db
    .prepare(
      'SELECT event_digest FROM event_journal_events WHERE stream_id=? ORDER BY stream_revision',
    )
    .all(desk.campaignId);
  return {
    campaign: digest(campaign),
    pilots: digest(pilots),
    receipts: receipts.length,
    operation: digest(operation),
    journal: digest(journal),
  };
}

export async function settleOnce(
  page: Page,
  desk: IDesk,
  battle: IBattle,
): Promise<IDesk['receipts'][number]> {
  const db = open(desk);
  const matchId = battle.session.id;
  const label = 'Apply Battle Result';
  try {
    const before = evidence(db, desk, matchId);
    expect(before.receipts).toBe(0);
    // A connection-local TEMP trigger would miss the web server's connection.
    const trigger = 'interrupt_solo_' + randomBytes(8).toString('hex');
    const quoted = db.prepare('SELECT quote(?)').pluck().get(matchId);
    db.exec(
      'CREATE TRIGGER ' +
        trigger +
        ' BEFORE INSERT ON solo_battle_receipts WHEN NEW.match_id=' +
        quoted +
        " BEGIN SELECT RAISE(ABORT,'fixture interrupted'); END",
    );
    try {
      await command(page, 'Apply', label, 500);
      await expect(
        page.getByRole('alert').filter({ hasText: /could not be saved/ }),
      ).toBeVisible();
      expect(evidence(db, desk, matchId)).toEqual(before);
    } finally {
      db.exec('DROP TRIGGER ' + trigger);
    }
    const reloaded = await command(page, 'Battle', 'Reload Saved State');
    expect(reloaded.battle).toEqual(battle);
    const reopened = await after(page, 'Battle', () =>
      page.reload({ waitUntil: 'domcontentloaded' }),
    );
    expect(reopened.battle).toEqual(battle);
    await expect(button(page, label)).toBeEnabled();
    let committed: IDesk['receipts'][number] | undefined;
    await page.route(
      '**/api/campaigns/*/solo',
      async (route) => {
        const request = route.request();
        expect(request.postDataJSON()).toEqual({ kind: 'Apply', matchId });
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        committed = (await response.json()).receipt;
        await route.abort('connectionreset');
      },
      { times: 1 },
    );
    await button(page, label).click();
    await expect
      .poll(() => committed?.matchId, {
        message: 'The intercepted Apply committed before its reply was dropped',
      })
      .toBe(matchId);
    await expect(
      page.getByRole('alert').filter({ hasText: /No reply/ }),
    ).toBeVisible();
    const saved = evidence(db, desk, matchId);
    expect(saved.receipts).toBe(1);
    expect(saved.campaign).not.toEqual(before.campaign);
    expect(saved.pilots).not.toEqual(before.pilots);
    const { receipt } = await command(page, 'Apply', label);
    expect(receipt).toEqual(committed);
    await expect(page.getByTestId('solo-review-receipt')).toBeVisible();
    await expect(button(page, label)).toHaveCount(0);
    expect(evidence(db, desk, matchId)).toEqual(saved);
    const records = JSON.parse(
      String(
        db
          .prepare('SELECT battle_records FROM pilots WHERE id=?')
          .pluck()
          .get(receipt.pilotIds[0]),
      ),
    ) as { matchId: string }[];
    expect(records.filter((record) => record.matchId === matchId)).toHaveLength(
      1,
    );
    return receipt;
  } finally {
    db.close();
  }
}

/** Compare the last visible replay row to the campaign's saved location totals. */
export async function recordedCondition(
  page: Page,
  battle: IBattle,
): Promise<(desk: IDesk, receipt: IDesk['receipts'][number]) => void> {
  const player = battle.session.units.find((unit) => unit.campaignCondition)!;
  const row = page.getByTestId('solo-review-replay-unit-' + player.id);
  await expect(row).toBeVisible();
  const [side, , , heat, armor, structure, wounds] = await row
    .getByRole('cell')
    .allTextContents();
  expect(side).toBe('Your Force');
  function total(values: Record<string, number>) {
    return Object.values(values).reduce((sum, value) => sum + value, 0);
  }
  return (desk, receipt) => {
    expect(receipt.matchId).toBe(battle.session.id);
    expect(receipt.pilotIds).toEqual([player.pilotRef]);
    const pilot = desk.pilots.find((p) => p.pilotId === player.pilotRef)!;
    const condition = desk.units.find(
      (u) => u.unit.unitId === receipt.unitIds[0],
    )!.condition!;
    expect([heat, armor, structure, wounds]).toEqual(
      [
        condition.heatEnd,
        total(condition.currentArmorPerLocation),
        total(condition.currentStructurePerLocation),
        pilot.wounds,
      ].map(String),
    );
  };
}

// These journeys leave repairs queued. Every missing point should have
// exactly one outstanding reservation, even after the next settlement.
function checkOutstandingWork(desk: IDesk, seat: IDesk['units'][number]) {
  const condition = seat.condition!;
  const limits = seat.limits!;
  expect(condition).toBeDefined();
  expect(limits).toBeDefined();
  const work = desk.repairs.filter(
    (ticket) => ticket.unitId === seat.unit.unitId,
  );
  // A destroyed unit is a write-off: the battle queues no repairs for it
  // (buildTicketsFromUnitState). Work queued earlier stays as it was.
  if (!condition.combatReady) {
    expect(
      work.filter((ticket) => ticket.matchId === condition.lastCombatOutcomeId),
    ).toEqual([]);
    return;
  }
  for (const [kind, maximum, current] of [
    ['armor', limits.maxArmorPerLocation, condition.currentArmorPerLocation],
    [
      'structure',
      limits.maxStructurePerLocation,
      condition.currentStructurePerLocation,
    ],
    ['ammo', limits.maxAmmoPerBin, condition.ammoRemaining],
  ] as const) {
    const tickets = work.filter((ticket) => ticket.kind === kind);
    for (const ticket of tickets) {
      const key = kind === 'ammo' ? ticket.ammoBinId! : ticket.location!;
      expect(Object.hasOwn(maximum, key)).toBe(true);
      expect(ticket.pointsToRestore).toBeGreaterThan(0);
    }
    for (const [key, max] of Object.entries(maximum)) {
      const queued = tickets
        .filter(
          (ticket) =>
            (kind === 'ammo' ? ticket.ammoBinId : ticket.location) === key,
        )
        .reduce((sum, ticket) => sum + ticket.pointsToRestore!, 0);
      expect(queued, kind + ' ' + key).toBe(max - (current[key] ?? max));
    }
  }
}

export async function checkSettledDesk(
  page: Page,
  before: IDesk,
  after: IDesk,
  receipt: IDesk['receipts'][number],
): Promise<void> {
  const { matchId, unitIds, pilotIds } = receipt;
  expect(after.receipts).toEqual([...before.receipts, receipt]);
  expect(after.operation).toBeNull();
  expect(
    after.missions.filter((row) => row.gameSessionId === matchId),
  ).toHaveLength(1);
  expect(after.balance).toBe(before.balance + receipt.payment);
  // The contract's payment, and the salvage share when the employer pays cash.
  const cash = after.salvage[matchId].exchangePaid ?? 0;
  expect(after.transactions).toEqual([
    ...before.transactions,
    expect.objectContaining({
      type: 'income',
      amount: receipt.payment - cash,
    }),
    ...(cash
      ? [expect.objectContaining({ type: 'salvage', amount: cash })]
      : []),
  ]);
  expect(after.salvage[matchId].totalValueMercenary).toBe(receipt.salvageValue);
  expect(
    after.repairs.filter((ticket) => ticket.matchId === matchId),
  ).toHaveLength(receipt.repairTickets);
  expect(after.repairs.filter((ticket) => ticket.matchId !== matchId)).toEqual(
    before.repairs,
  );
  expect(new Set(after.repairs.map((ticket) => ticket.ticketId)).size).toBe(
    after.repairs.length,
  );
  expect(unitIds).toHaveLength(1);
  expect(pilotIds).toHaveLength(1);
  expect(before.pilots.map((pilot) => pilot.pilotId)).toContain(pilotIds[0]);
  for (const original of before.pilots) {
    const pilot = after.pilots.find((row) => row.pilotId === original.pilotId)!;
    if (!pilotIds.includes(pilot.pilotId)) {
      expect(pilot).toEqual(original);
      continue;
    }
    expect(pilot.campaignMissions).toBe(original.campaignMissions + 1);
    const facts = summary(page, 'Roster and Readiness')
      .getByTestId('solo-roster-unit-' + unitIds[0])
      .getByRole('definition')
      .filter({ has: page.getByText(pilot.pilotName, { exact: true }) });
    // A pilot killed in action can still earn kill XP but gets no scenario XP.
    if (pilot.status === 'kia') {
      expect(pilot.xp).toBeGreaterThanOrEqual(original.xp);
      await expect(facts.getByText('KIA', { exact: true })).toBeVisible();
    } else {
      expect(pilot.xp).toBeGreaterThan(original.xp);
    }
    expect(pilot.campaignXpEarned - original.campaignXpEarned).toBe(
      pilot.xp - original.xp,
    );
    await expect(
      facts.getByText(pilot.xp + ' XP', { exact: true }),
    ).toBeVisible();
  }
  for (const original of before.units) {
    const { unitId } = original.unit;
    const now = after.units.find((row) => row.unit.unitId === unitId)!;
    if (unitIds.includes(unitId)) {
      expect(now.condition?.lastCombatOutcomeId).toBe(matchId);
      checkOutstandingWork(after, now);
    } else expect(now.condition).toEqual(original.condition);
  }
  await expect(summary(page, 'Mission History')).toContainText('Salvage value');
  await expect(page.getByTestId('campaign-balance')).toContainText(
    after.balance.toLocaleString('en-US'),
  );
}
