/**
 * Pilot recovery between deployments: care, training and practice change the
 * campaign and the vault once, refuse anything stale or unauthorised, and
 * leave every saved fact untouched when they fail.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterEntry,
} from '@/types/campaign/SerializedCampaign';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';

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
  freshAccess,
  saveProgress,
  operationSettings,
  orderRows,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { simulateSoloBattle } from '@/lib/campaign/battle/soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { GameSide } from '@/types/gameplay';

import { recoverSoloCampaign } from '../soloRecovery';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;
const desk = (access: Access) => soloOperationDesk(access);

function editPilots(
  body: SerializedCampaignBody,
  patch: Record<string, Partial<SerializedCampaignRosterEntry>>,
): SerializedCampaignBody {
  const roster = body.rosterProjection!;
  return {
    ...body,
    rosterProjection: {
      ...roster,
      pilots: roster.pilots.map((p) => ({ ...p, ...patch[p.pilotId] })),
    },
  };
}

/**
 * Wizard order: p1 (bravo), p2 (alpha), reserve. Alpha's pilot comes home
 * wounded; bravo's is healthy with a large unspent campaign XP pool and an
 * unrelated vault career; the reserve has no XP at all.
 */
function enroll(mode: SoloMode, access: Access = freshAccess()) {
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  const [bravoPilot, alphaPilot, reserve] = desk(access).pilots.map(
    (p) => p.pilotId,
  );
  saveProgress(access, (body) =>
    editPilots(body, {
      [alphaPilot]: {
        status: CampaignPilotStatus.Wounded,
        wounds: 2,
        recoveryTime: 14,
      },
      [bravoPilot]: { xp: 400, campaignXpEarned: 400 },
    }),
  );
  expect(getPilotRepository().addXp(bravoPilot, 7).success).toBe(true);
  restart();
  return { access, alphaPilot, bravoPilot, reserve };
}

function pilot(access: Access, pilotId: string) {
  return desk(access).pilots.find((p) => p.pilotId === pilotId)!;
}

function quotes(access: Access): readonly ISoloRecoveryQuote[] {
  const recovery = desk(access).recovery;
  expect(recovery).toBeDefined();
  return recovery!;
}

function quote(
  access: Access,
  kind: ISoloRecoveryQuote['kind'],
  pilotId: string,
  title?: RegExp,
) {
  const found = quotes(access).find(
    (q) =>
      q.kind === kind &&
      q.pilotId === pilotId &&
      (title === undefined || title.test(q.title)),
  );
  expect(found).toBeDefined();
  return found!;
}

function recover(
  access: Access,
  quoteId: string,
  expected = desk(access).head,
) {
  recoverSoloCampaign(access, { kind: 'Recover', quoteId, expected });
}

/** Everything a failed or replayed order must leave exactly as it was. */
function facts(access: Access) {
  const db = soloDatabase();
  const vault = getPilotRepository();
  const source = readSoloSource(db, access);
  return {
    desk: desk(access),
    head: source.head,
    body: source.record.body,
    vault: desk(access).pilots.map((p) => vault.getById(p.pilotId)),
  };
}

/** Vault fields no recovery order may touch. */
function career(pilotId: string) {
  const {
    skills: _skills,
    updatedAt: _updatedAt,
    ...rest
  } = getPilotRepository().getById(pilotId)!;
  return rest;
}

async function deployBoth(access: Access, commandId: string) {
  const current = desk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    rosterUnitIds: ['alpha', 'bravo'],
    commandId,
    expected: current.head,
    offerId: current.offers[0].id,
    forceId: current.forces[0].id,
  });
  return { review, battle: await launchSoloOperation(access, review) };
}

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('counts a free rest just once and never offers it for a unit outside this roster', () => {
    const { access, alphaPilot } = enroll(mode);
    saveProgress(access, (body) => ({
      ...body,
      unitCombatStates: {
        ...body.unitCombatStates,
        alpha: { ...body.unitCombatStates.alpha, heatEnd: 4 },
        gone: { ...body.unitCombatStates.alpha, unitId: 'gone', heatEnd: 9 },
      },
    }));
    const before = desk(access);
    const rest = before.recovery!.find(
      (row) => row.kind === 'rest' && row.days === 14,
    )!;
    expect(rest.cost).toBe(0);
    recover(access, rest.id, before.head);
    restart();
    const after = facts(access);
    expect(after.desk.currentDate).toBe(rest.endsOn);
    expect(after.desk.balance).toBe(before.balance - rest.upkeep);
    expect(orderRows(after.desk.transactions)).toHaveLength(
      orderRows(before.transactions).length + 1,
    );
    expect(after.body.unitCombatStates.alpha.heatEnd).toBe(0);
    expect(after.body.unitCombatStates.gone.heatEnd).toBe(9);
    expect(pilot(access, alphaPilot)).toMatchObject({
      wounds: 0,
      recoveryTime: 0,
      status: CampaignPilotStatus.Active,
    });
    expect(quotes(access).some((row) => row.kind === 'rest')).toBe(false);
    recover(access, rest.id, before.head);
    expect(facts(access)).toEqual(after);
  });

  it('keeps the desk usable if the end of a recovery clock is outside the calendar', () => {
    const { access, alphaPilot, reserve } = enroll(mode);
    saveProgress(access, (body) =>
      editPilots(body, { [alphaPilot]: { recoveryTime: 2_000_000_000 } }),
    );
    const before = desk(access);
    expect(before.offers.length).toBeGreaterThan(0);
    expect(quote(access, 'practice', reserve).blocked).toBeUndefined();
    expect(
      before.recovery?.some(
        (row) => !row.blocked && row.days === 2_000_000_000,
      ),
    ).toBe(false);
  });

  it('does not break the rest of the desk or offer orders on an ambiguous roster', () => {
    const { access } = enroll(mode);
    saveProgress(access, (body) => {
      const roster = body.rosterProjection!;
      return {
        ...body,
        rosterProjection: {
          ...roster,
          pilots: [...roster.pilots, roster.pilots[0]],
        },
      };
    });
    const before = desk(access);
    expect(before.recovery ?? []).toEqual([]);
    expect(before.offers.length).toBeGreaterThan(0);
  });

  it('heals, trains and practises once each, and the next battle uses the result', async () => {
    const { access, alphaPilot, bravoPilot, reserve } = enroll(mode);
    const vault = getPilotRepository();
    const start = desk(access);
    const options = readSoloSource(soloDatabase(), access).record.body.options;

    // Quotes are stable content: the same head and actor show the same ids.
    restart();
    expect(desk(access).recovery).toEqual(start.recovery);
    expect(quotes(access).filter((q) => q.kind === 'care')).toEqual([
      expect.objectContaining({ pilotId: alphaPilot }),
    ]);

    const care = quote(access, 'care', alphaPilot);
    expect(care.blocked).toBeUndefined();
    expect(care.days).toBe(2);
    expect(care.cost).toBeGreaterThan(0);
    recover(access, care.id, start.head);
    const healed = desk(access);
    expect(healed.balance).toBe(start.balance - care.cost - care.upkeep);
    expect(healed.currentDate).toBe(care.endsOn);
    expect(pilot(access, alphaPilot)).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
    });
    const careTx = orderRows(
      healed.transactions.slice(start.transactions.length),
    );
    expect(careTx).toHaveLength(1);
    expect(Math.abs(careTx[0].amount)).toBe(care.cost);

    const bravoBefore = pilot(access, bravoPilot);
    const skillsBefore = vault.getById(bravoPilot)!.skills;
    const careerBefore = career(bravoPilot);
    const train = quote(access, 'train', bravoPilot, /Gunnery/);
    expect(train.blocked).toBeUndefined();
    expect(train.cost).toBe(1000);
    expect(train.days).toBe(1);
    recover(access, train.id, healed.head);
    const trained = desk(access);
    expect(trained.balance).toBe(healed.balance - 1000 - train.upkeep);
    expect(trained.currentDate).toBe(train.endsOn);
    expect(vault.getById(bravoPilot)!.skills).toEqual({
      ...skillsBefore,
      gunnery: skillsBefore.gunnery - 1,
    });
    expect(career(bravoPilot)).toEqual(careerBefore);
    const bravoAfter = pilot(access, bravoPilot);
    expect(bravoAfter.xp).toBeLessThan(bravoBefore.xp);
    expect(bravoAfter.xp).toBeGreaterThanOrEqual(0);
    expect(bravoAfter.campaignXpEarned).toBe(bravoBefore.campaignXpEarned);

    const reserveBefore = pilot(access, reserve);
    const practice = quote(access, 'practice', reserve);
    expect(practice.days).toBe(1);
    expect(practice.cost).toBeGreaterThan(0);
    recover(access, practice.id, trained.head);
    const practised = desk(access);
    expect(practised.balance).toBe(
      trained.balance - practice.cost - practice.upkeep,
    );
    expect(practised.currentDate).toBe(practice.endsOn);
    expect(options.vocationalXP).toEqual(expect.any(Number));
    expect(pilot(access, reserve).xp).toBe(
      reserveBefore.xp + options.vocationalXP!,
    );
    expect(orderRows(practised.transactions)).toHaveLength(
      orderRows(start.transactions).length + 3,
    );
    expect(new Set(practised.transactions.map((t) => t.id)).size).toBe(
      practised.transactions.length,
    );
    const after = facts(access);

    // Each reply was lost; the retries, in any order and across a restart,
    // are already satisfied and charge nothing.
    restart();
    for (const [order, head] of [
      [care, start.head],
      [practice, trained.head],
      [train, healed.head],
    ] as const) {
      expect(() => recover(access, order.id, head)).not.toThrow();
      expect(facts(access)).toEqual(after);
    }

    const { battle } = await deployBoth(access, 'after-recovery');
    const player = (pilotId: string) =>
      battle.session.units.find(
        (u) => u.side === GameSide.Player && u.pilotRef === pilotId,
      )!;
    expect(player(alphaPilot).campaignCondition?.pilotWounds ?? 0).toBe(0);
    expect(player(bravoPilot).gunnery).toBe(skillsBefore.gunnery - 1);
    expect(player(bravoPilot).piloting).toBe(skillsBefore.piloting);

    // A lost reply retried during the next operation still changes nothing.
    const fighting = facts(access);
    restart();
    expect(() => recover(access, train.id, healed.head)).not.toThrow();
    expect(() => recover(access, care.id, start.head)).not.toThrow();
    expect(facts(access)).toEqual(fighting);

    // Settlement credits this battle only. It cannot undo the training or
    // refund the XP spent to improve that rating.
    simulateSoloBattle(access, battle.session.id, battle.session.events.length);
    const receipt = applySoloBattle(access, battle.session.id);
    expect(receipt.pilotIds).toContain(bravoPilot);
    restart();
    const settled = pilot(access, bravoPilot);
    const earned = settled.campaignXpEarned - bravoAfter.campaignXpEarned;
    expect(earned).toBeGreaterThan(0);
    expect(settled.xp).toBe(bravoAfter.xp + earned);
    expect(getPilotRepository().getById(bravoPilot)?.skills).toEqual({
      ...skillsBefore,
      gunnery: skillsBefore.gunnery - 1,
    });
    const recorded = facts(access);
    recover(access, train.id, healed.head);
    expect(facts(access)).toEqual(recorded);
  });

  it('refuses stale quotes, a new head, unknown ids and foreign access without a write', () => {
    const { access, alphaPilot, reserve } = enroll(mode);
    const other = enroll(mode, freshAccess('other-company'));
    const first = desk(access);
    const care = quote(access, 'care', alphaPilot);
    const practice = quote(access, 'practice', reserve);
    recover(access, practice.id, first.head);
    const moved = facts(access);
    const unchanged = () => expect(facts(access)).toEqual(moved);

    // Refreshing the campaign head cannot make yesterday's offer current.
    const oldOffers = new Set(first.offers.map((row) => row.id));
    expect(moved.desk.offers.length).toBeGreaterThan(0);
    expect(moved.desk.offers.filter((row) => oldOffers.has(row.id))).toEqual(
      [],
    );
    expect(moved.desk.transactions.at(-1)?.date).toBe(practice.endsOn);
    expect(() =>
      prepareSoloOperation(access, {
        ...operationSettings,
        rosterUnitIds: ['bravo'],
        commandId: 'expired-offer',
        expected: moved.desk.head,
        offerId: first.offers[0].id,
        forceId: first.forces[0].id,
      }),
    ).toThrow(/offers have changed/i);
    unchanged();

    // The care quote was priced against the old head.
    expect(() => recover(access, care.id, moved.desk.head)).toThrow();
    expect(() => recover(access, care.id, first.head)).toThrow();
    unchanged();
    const fresh = quote(access, 'care', alphaPilot);
    expect(fresh.id).not.toBe(care.id);
    expect(() => recover(access, fresh.id, first.head)).toThrow();
    expect(() => recover(access, 'a'.repeat(64), moved.desk.head)).toThrow();
    unchanged();

    // Another campaign's quote, credential or id gets nothing.
    const foreign = quote(other.access, 'care', other.alphaPilot);
    expect(() => recover(access, foreign.id, moved.desk.head)).toThrow();
    const stranger = { ...access, credential: other.access.credential };
    expect(() =>
      recoverSoloCampaign(stranger, {
        kind: 'Recover',
        quoteId: fresh.id,
        expected: moved.desk.head,
      }),
    ).toThrow();
    expect(() =>
      recoverSoloCampaign(access, {
        kind: 'Recover',
        quoteId: fresh.id,
        expected: moved.desk.head,
        cost: 0,
      } as never),
    ).toThrow();
    unchanged();
    expect(pilot(other.access, other.alphaPilot)).toMatchObject({
      status: CampaignPilotStatus.Wounded,
      wounds: 2,
    });
  });

  it('offers nothing and refuses every order while a deployment is reviewed or fought', async () => {
    const { access, alphaPilot, bravoPilot } = enroll(mode);
    const before = desk(access);
    const care = quote(access, 'care', alphaPilot);
    const train = quote(access, 'train', bravoPilot, /Gunnery/);
    const review = prepareSoloOperation(access, {
      ...operationSettings,
      rosterUnitIds: ['bravo'],
      commandId: 'locked',
      expected: before.head,
      offerId: before.offers[0].id,
      forceId: before.forces[0].id,
    });
    const staged = facts(access);
    expect(staged.desk.recovery ?? []).toEqual([]);
    expect(() => recover(access, care.id, before.head)).toThrow();
    expect(() => recover(access, train.id, staged.desk.head)).toThrow();
    expect(facts(access)).toEqual(staged);

    await launchSoloOperation(access, review);
    const fighting = facts(access);
    expect(fighting.desk.recovery ?? []).toEqual([]);
    expect(() => recover(access, care.id, before.head)).toThrow();
    expect(() => recover(access, train.id, fighting.desk.head)).toThrow();
    expect(facts(access)).toEqual(fighting);
  });

  it('blocks care without the funds and training without the XP', () => {
    const { access, alphaPilot, reserve } = enroll(mode);
    const price = quote(access, 'care', alphaPilot).cost;
    saveProgress(access, (body) => ({
      ...body,
      finances: { ...body.finances, balance: price - 1 },
    }));
    restart();
    const poor = facts(access);
    const care = quote(access, 'care', alphaPilot);
    expect(care.cost).toBe(price);
    expect(care.blocked).toEqual(expect.any(String));
    expect(() => recover(access, care.id)).toThrow();

    const unearned = quotes(access).filter(
      (q) => q.kind === 'train' && q.pilotId === reserve,
    );
    expect(unearned.length).toBeGreaterThan(0);
    for (const q of unearned) {
      expect(q.blocked).toEqual(expect.any(String));
      expect(() => recover(access, q.id)).toThrow();
    }
    expect(facts(access)).toEqual(poor);
  });

  it('rolls back the vault and the campaign when the campaign write fails after the vault update', () => {
    const { access, bravoPilot } = enroll(mode);
    const db = soloDatabase();
    const vault = getPilotRepository();
    const before = facts(access);
    const train = quote(access, 'train', bravoPilot, /Gunnery/);
    const update = vault.update.bind(vault);
    const spy = jest
      .spyOn(vault, 'update')
      .mockImplementation((id, changes) => {
        const result = update(id, changes);
        // Fail the next campaign write, inside the same transaction.
        db.exec(
          mode === 'snapshot'
            ? "CREATE TEMP TRIGGER IF NOT EXISTS fail_recovery BEFORE INSERT ON campaigns BEGIN SELECT RAISE(ABORT,'recovery interrupted'); END"
            : "CREATE TEMP TRIGGER IF NOT EXISTS fail_recovery BEFORE INSERT ON event_journal_events BEGIN SELECT RAISE(ABORT,'recovery interrupted'); END",
        );
        return result;
      });
    try {
      expect(() => recover(access, train.id, before.desk.head)).toThrow(
        /interrupted/,
      );
      expect(spy).toHaveBeenCalledWith(bravoPilot, expect.anything());
    } finally {
      spy.mockRestore();
      db.exec('DROP TRIGGER IF EXISTS fail_recovery');
    }
    expect(facts(access)).toEqual(before);
    restart();
    expect(facts(access)).toEqual(before);

    // The same quote still runs exactly once after the failure.
    recover(access, train.id, before.desk.head);
    const trained = facts(access);
    expect(trained.desk.balance).toBe(
      before.desk.balance - train.cost - train.upkeep,
    );
    expect(getPilotRepository().getById(bravoPilot)!.skills.gunnery).toBe(
      before.vault.find((p) => p?.id === bravoPilot)!.skills.gunnery - 1,
    );
    recover(access, train.id, before.desk.head);
    expect(facts(access)).toEqual(trained);
  });
});
