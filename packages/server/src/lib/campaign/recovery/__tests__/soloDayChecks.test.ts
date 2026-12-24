/**
 * Days that pass on the Solo desk run the steps that roll dice. The quote
 * names them without a result; accepting it runs them once. The campaign's
 * seed is fixed, and with a turnover target of 13 somebody leaves.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  restart,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  enrollSeededCompany,
  freshAccess,
  orderRows,
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';

import { recoverSoloCampaign } from '../../authority/soloRecovery';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;

/** With no contract a day counts a quarter, so each unit is due every fourth.
 *
 * A rest from 25 January to 8 February, over the monthly turnover check. */
function enroll(mode: SoloMode, flag = true, allHurt = false) {
  const access = freshAccess();
  enrollSeededCompany(
    access,
    mode,
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: '3025-01-25T00:00:00.000Z', rngSeed: 2 },
  );
  const [, patient] = soloOperationDesk(access).pilots.map((p) => p.pilotId);
  saveProgress(access, (saved) => {
    const roster = saved.rosterProjection!;
    const { soloDayChecks: _soloDayChecks, ...options } = saved.options;
    return {
      ...saved,
      currentDate: '3025-01-25T00:00:00.000Z',
      options: {
        ...options,
        ...(flag && { soloDayChecks: true }),
        turnoverFixedTargetNumber: 13,
        checkMaintenance: true,
        maintenanceCycleDays: 1,
      },
      rosterProjection: {
        ...roster,
        pilots: roster.pilots.map((entry) =>
          entry.pilotId === patient || allHurt
            ? {
                ...entry,
                status: CampaignPilotStatus.Wounded,
                wounds: 2,
                recoveryTime: entry.pilotId === patient ? 14 : 3,
              }
            : entry,
        ),
      },
    };
  });
  return access;
}

function restQuote(access: Access) {
  const desk = soloOperationDesk(access);
  const quote = desk.recovery!.find((row) => row.title === 'Rest for 14 days')!;
  return { desk, quote };
}

function accept(access: Access, { desk, quote }: ReturnType<typeof restQuote>) {
  recoverSoloCampaign(access, {
    kind: 'Recover',
    quoteId: quote.id,
    expected: desk.head,
  });
}

const facts = (access: Access) => ({
  desk: soloOperationDesk(access),
  body: body(access),
});

it('turns the checks on for a new solo campaign', () => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'snapshot');
  expect(body(access).options.soloDayChecks).toBe(true);
});

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('names the checks without rolling them', () => {
    const access = enroll(mode);
    const before = body(access);
    const { quote } = restQuote(access);
    expect(quote.checks).toEqual({
      lines: [
        'Maintenance checks on 3025-01-28, 3025-02-01, 3025-02-05.',
        'Turnover checks on 3025-02-01.',
      ],
      balanceMayChange: true,
    });
    expect(body(access)).toEqual(before);
  });

  it('applies them on acceptance and keeps what happened, once', () => {
    const access = enroll(mode);
    const offered = restQuote(access);
    accept(access, offered);
    restart();
    const after = facts(access);
    // The commander is immune to turnover; everyone else active leaves.
    const gone = after.desk.pilots.filter(
      (p) => p.departureReason !== undefined,
    );
    expect(gone.length).toBeGreaterThan(0);
    const receipt = orderRows(after.desk.transactions).at(-1)!;
    for (const pilot of gone)
      expect(receipt.notes).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`3025-02-01: ${pilot.pilotName} has `),
        ]),
      );
    expect(after.body.unitMaintenance?.alpha.lastCheck?.date).toBe(
      '3025-02-05',
    );
    const payouts = after.desk.transactions
      .filter((row) => row.id.startsWith('turnover-payout-'))
      .reduce((sum, row) => sum + row.amount, 0);
    // Whoever left on the 1st is out of the salaries the quote counted.
    expect(after.desk.transactions.some((row) => row.type === 'salary')).toBe(
      true,
    );
    expect(after.desk.balance).toBeGreaterThan(
      offered.desk.balance - offered.quote.upkeep - payouts,
    );
    accept(access, offered);
    expect(facts(access)).toEqual(after);
  });

  it('names a turnover check for people who recover before it', () => {
    const { quote } = restQuote(enroll(mode, true, true));
    expect(quote.checks?.lines).toContain('Turnover checks on 3025-02-01.');
  });

  it('leaves everything as it was when the campaign write fails', () => {
    const access = enroll(mode);
    const offered = restQuote(access);
    const before = facts(access);
    const db = soloDatabase();
    db.exec(
      mode === 'snapshot'
        ? "CREATE TEMP TRIGGER fail_days BEFORE INSERT ON campaigns BEGIN SELECT RAISE(ABORT,'days interrupted'); END"
        : "CREATE TEMP TRIGGER fail_days BEFORE INSERT ON event_journal_events BEGIN SELECT RAISE(ABORT,'days interrupted'); END",
    );
    try {
      expect(() => accept(access, offered)).toThrow('days interrupted');
    } finally {
      db.exec('DROP TRIGGER IF EXISTS fail_days');
    }
    expect(facts(access)).toEqual(before);
  });

  it('rolls nothing in a campaign from before the checks', () => {
    const access = enroll(mode, false);
    const offered = restQuote(access);
    expect(offered.quote).not.toHaveProperty('checks');
    accept(access, offered);
    const after = facts(access);
    expect(after.desk.pilots.some((p) => p.departureReason)).toBe(false);
    expect(after.body.unitMaintenance?.alpha?.lastCheck).toBeUndefined();
    expect(orderRows(after.desk.transactions).at(-1)).not.toHaveProperty(
      'notes',
    );
  });
});
