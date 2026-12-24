/**
 * A quoted service changes this campaign only. The old deployment, a replayed
 * command and the next open operation must never charge it again.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';

import { executeSoloRequest } from '@/api-routes/soloCampaignCommands';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { soloCommandSchema } from '@/lib/campaign/battle/soloCommand';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { GameSide } from '@/types/gameplay';

import { loadSoloBattle, simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { findSoloBattle, restart, withSoloDatabase } from './soloFixture';
import {
  damagedButDeployable,
  enrollSeededPair,
  freshAccess,
  saveProgress,
  operationSettings,
  orderRows,
  soloHeadPosition,
} from './soloOperationsFixture';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

function nextMission(desk: ISoloOperationDesk, commandId: string) {
  return {
    ...operationSettings,
    turnLimit: 2,
    commandId,
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  };
}

/** An open order for alpha that buys at least two of one part. */
const splittableOrder = (desk: ISoloOperationDesk) =>
  desk.recovery!.find(
    (q) =>
      q.unitId === 'alpha' &&
      (q.kind === 'repair' || q.kind === 'reload') &&
      !q.blocked &&
      q.stock.length === 1 &&
      q.stock[0].available === 0 &&
      q.stock[0].buy >= 2,
  );

const foughtCampaign = (mode: SoloMode) =>
  findSoloBattle({
    needs: 'alpha damaged and deployable, with a part to buy two or more of',
    firstSeed: 13,
    play: (seed) => fightAndSettle(mode, seed),
    fits: ({ ended, desk }) =>
      damagedButDeployable(ended) && splittableOrder(desk()) !== undefined,
  });

/** Enroll, fight one real battle and settle it. */
async function fightAndSettle(mode: SoloMode, rngSeed: number) {
  const access = freshAccess();
  enrollSeededPair(access, mode, {
    currentDate: '2026-01-01T00:00:00.000Z',
    rngSeed,
  });
  const desk = () => soloOperationDesk(access);
  const first = await launchSoloOperation(
    access,
    prepareSoloOperation(access, nextMission(desk(), 'alpha-damage')),
  );
  const matchId = first.session.id;
  const ended = simulateSoloBattle(
    access,
    matchId,
    first.session.events.length,
  );
  const receipt = applySoloBattle(access, matchId);
  return { access, desk, matchId, ended, receipt };
}

/** Everything a refused or replayed order must leave exactly as it was. */
function facts(access: Access) {
  const source = readSoloSource(soloDatabase(), access);
  return {
    desk: soloOperationDesk(access),
    head: source.head,
    body: source.record.body,
  };
}

/** Condition and limit fields each restorable ticket kind targets. */
const POOLS = {
  armor: ['currentArmorPerLocation', 'maxArmorPerLocation'],
  structure: ['currentStructurePerLocation', 'maxStructurePerLocation'],
  ammo: ['ammoRemaining', 'maxAmmoPerBin'],
} as const;

function poolOf(ticket: IRepairTicket) {
  expect(ticket.kind in POOLS).toBe(true);
  const [current, limit] = POOLS[ticket.kind as keyof typeof POOLS];
  const key = ticket.kind === 'ammo' ? ticket.ammoBinId : ticket.location;
  expect(key).toEqual(expect.any(String));
  return { current, limit, key: key! };
}

it.each(['snapshot', 'journal'] as const)(
  'waits for unresolved results and keeps settlement receipts after a long rest (%s)',
  async (mode) => {
    const { access, desk, matchId, receipt, ended } =
      await foughtCampaign(mode);
    const { body } = facts(access);
    const outcome = body.recentlyAppliedOutcomes!.find(
      (row) => row.matchId === matchId,
    )!;
    expect(outcome.matchId).toBe(matchId);
    const previous = desk().recovery!.find((row) => !row.blocked)!;
    saveProgress(access, (current) => ({
      ...current,
      pendingBattleOutcomes: [{ ...outcome, matchId: 'still-pending' }],
    }));
    const pending = facts(access);
    expect(pending.desk.recovery ?? []).toEqual([]);
    await expect(
      executeSoloRequest(access, {
        kind: 'Recover',
        expected: pending.head,
        quoteId: previous.id,
      }),
    ).rejects.toThrow(/pending/i);
    expect(facts(access)).toEqual(pending);

    saveProgress(access, (current) => {
      const roster = current.rosterProjection!;
      return {
        ...current,
        pendingBattleOutcomes: [],
        rosterProjection: {
          ...roster,
          pilots: roster.pilots.map((p, index) =>
            index === 2
              ? {
                  ...p,
                  status: CampaignPilotStatus.Critical,
                  wounds: 5,
                  recoveryTime: 35,
                }
              : p,
          ),
        },
      };
    });
    const before = desk();
    const rest = before.recovery!.find(
      (q) => q.kind === 'rest' && q.days === 35,
    )!;
    const command = {
      kind: 'Recover',
      expected: before.head,
      quoteId: rest.id,
    } as const;
    await executeSoloRequest(access, command);
    restart();
    const after = facts(access);
    expect(after.body.recentlyAppliedOutcomes).toEqual([]);
    expect(after.body.processedBattleIds).toContain(matchId);
    expect(after.desk.repairs).toEqual(before.repairs);
    expect(after.desk.pilots[2]).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
    });
    expect(await executeSoloRequest(access, command)).toEqual({
      desk: after.desk,
    });
    expect(applySoloBattle(access, matchId)).toEqual(receipt);
    expect(loadSoloBattle(access, matchId)).toEqual(ended);
    expect(facts(access)).toEqual(after);
  },
);

it.each([
  // Three pilots at 50 a day, against one monthly payroll on the 1st.
  { mode: 'snapshot', byRole: false, payrolls: 3 },
  { mode: 'journal', byRole: true, payrolls: 1 },
] as const)(
  'pays wages, maintenance and a loan once for each day spent between missions ($mode, by role: $byRole)',
  async ({ mode, byRole, payrolls }) => {
    const { access, desk } = await foughtCampaign(mode);
    const wounded = (body: SerializedCampaignBody, days: number) => {
      const roster = body.rosterProjection!;
      return {
        ...roster,
        pilots: roster.pilots.map((p, index) =>
          index === 2
            ? {
                ...p,
                status: CampaignPilotStatus.Wounded,
                wounds: 1,
                recoveryTime: days,
              }
            : p,
        ),
      };
    };
    saveProgress(access, (body) => ({
      ...body,
      options: { ...body.options, useRoleBasedSalaries: byRole },
      rosterProjection: wounded(body, 3),
      loans: [
        {
          id: 'loan-1',
          principal: 250,
          interestRate: 0,
          termDays: 3,
          remainingBalance: 250,
          dailyRepayment: 100,
          takenOnDate: body.currentDate,
          status: 'active',
        },
      ],
    }));
    const before = facts(access);
    const rest = before.desk.recovery!.find(
      (q) => q.kind === 'rest' && q.days === 3,
    )!;
    expect(rest.cost).toBe(0);
    // Three days: three pilots, two Locusts by kind and weight, and the loan.
    if (!byRole)
      expect(rest.upkeep).toBe(3 * (3 * 50 + Math.round(2 * 2.68)) + 250);
    expect(rest.balanceAfter).toBe(before.desk.balance - rest.upkeep);
    const command = {
      kind: 'Recover',
      expected: before.desk.head,
      quoteId: rest.id,
    } as const;
    await executeSoloRequest(access, command); // Lose this reply.
    restart();
    await executeSoloRequest(access, command);
    const after = facts(access);
    expect(after.desk.balance).toBe(rest.balanceAfter);
    expect(after.desk.currentDate).toBe(rest.endsOn);
    expect(after.body.loans).toMatchObject([
      { remainingBalance: 0, status: 'repaid' },
    ]);
    const added = after.desk.transactions.slice(
      before.desk.transactions.length,
    );
    const paid = (kind: string) =>
      added.filter((row) => row.id.startsWith(`tx-${kind}-`)).length;
    expect(paid('salary')).toBe(payrolls);
    expect(paid('maintenance')).toBe(3);
    expect(paid('loan-repayment')).toBe(3);
    expect(orderRows(added)).toHaveLength(1);
    expect(
      added.reduce((sum, row) => sum + Math.abs(row.amount), 0),
    ).toBeCloseTo(rest.upkeep, 2);

    // A campaign started before the days cost anything stays free.
    saveProgress(access, (body) => {
      const { soloDailyCosts: _, ...options } = body.options;
      return { ...body, options, rosterProjection: wounded(body, 2) };
    });
    const free = desk().recovery!.find(
      (q) => q.kind === 'rest' && q.days === 2,
    )!;
    expect(free).toMatchObject({ upkeep: 0, balanceAfter: desk().balance });
  },
);

it.each(['snapshot', 'journal'] as const)(
  'funds real repair tickets once and launches with the repaired armor and ammo (%s)',
  async (mode) => {
    const { access, desk, matchId, ended, receipt } =
      await foughtCampaign(mode);
    const source = () => readSoloSource(soloDatabase(), access);
    const before = desk();
    expect(before.repairs.length).toBeGreaterThan(0);
    expect(before.recovery).toBeDefined();
    const offer = before.recovery!.find(
      (o) => o.unitId === 'alpha' && o.kind === 'service',
    )!;
    expect(offer).toBeDefined();
    expect(offer.cost).toBeGreaterThan(0);
    expect(offer.days).toBeGreaterThan(0);
    expect(offer.stock.some((s) => s.buy > 0)).toBe(true);
    const command = {
      kind: 'Recover',
      quoteId: offer.id,
      expected: before.head,
    } as const;
    expect(soloCommandSchema.safeParse(command).success).toBe(true);
    expect(soloCommandSchema.safeParse({ ...command, cost: 0 }).success).toBe(
      false,
    );
    await executeSoloRequest(access, command); // Lose this reply.
    restart();
    const after = desk();
    expect(after.currentDate).toBe(offer.endsOn);
    expect(after.balance).toBe(before.balance - offer.cost - offer.upkeep);
    expect(orderRows(after.transactions)).toHaveLength(
      orderRows(before.transactions).length + 1,
    );
    expect(soloHeadPosition(after.head)).toBe(
      soloHeadPosition(before.head) + 1,
    );
    expect(after.repairs).toEqual([]);
    const unit = after.units.find((u) => u.unit.unitId === 'alpha')!;
    expect(unit.status).toBe('eligible');
    expect(unit.condition).toMatchObject({
      heatEnd: 0,
      currentArmorPerLocation: unit.limits!.maxArmorPerLocation,
      ammoRemaining: unit.limits!.maxAmmoPerBin,
    });
    expect(source().record.body.partsInventory ?? []).toEqual([]);
    expect(await executeSoloRequest(access, command)).toEqual({ desk: after });
    expect(applySoloBattle(access, matchId)).toEqual(receipt);
    expect(loadSoloBattle(access, matchId)).toEqual(ended);
    expect(desk()).toEqual(after);

    const review = prepareSoloOperation(
      access,
      nextMission(after, 'after-service'),
    );
    expect(desk().recovery ?? []).toEqual([]);
    const opened = await launchSoloOperation(access, review);
    const player = opened.session.units.find(
      (u) => u.side === GameSide.Player,
    )!;
    expect(player.campaignCondition).toEqual({
      pilotWounds: 0,
      heat: 0,
      armor: unit.condition!.currentArmorPerLocation,
      structure: unit.condition!.currentStructurePerLocation,
      ammo: unit.condition!.ammoRemaining,
    });
    expect(await executeSoloRequest(access, command)).toEqual({ desk: desk() });
    expect(desk().balance).toBe(after.balance);
    expect(desk().transactions).toEqual(after.transactions);
  },
);

it.each(['snapshot', 'journal'] as const)(
  'buys only the deficit for one target from partial stock and leaves the rest of the damage queued (%s)',
  async (mode) => {
    const { access, desk, matchId, ended, receipt } =
      await foughtCampaign(mode);
    const alpha = (d: ISoloOperationDesk) =>
      d.units.find((u) => u.unit.unitId === 'alpha')!;
    const titled = (d: ISoloOperationDesk, title: string) =>
      d.recovery!.find((q) => q.title === title)!;

    // One real single-target order with nothing on hand and room to split.
    const fought = desk();
    const target = splittableOrder(fought)!;
    const [{ partId, buy: need }] = target.stock;
    const unitPrice = target.cost / need;
    expect(Number.isInteger(unitPrice) && unitPrice > 0).toBe(true);
    const seed = Math.floor(need / 2);

    // The owner already holds part of the deficit.
    saveProgress(access, (body) => ({
      ...body,
      partsInventory: [
        ...(body.partsInventory ?? []),
        {
          inventoryId: 'owner-stock',
          partId,
          partName: partId,
          quantity: seed,
          source: 'manual',
          acquiredAt: body.currentDate,
        },
      ],
    }));
    const stocked = facts(access);

    // A pinned construction that no longer matches its assigned copy is
    // refused at commit, before any purchase, date or head change.
    const limits = alpha(stocked.desk).limits!;
    const condition = alpha(stocked.desk).condition!;
    const intact = Object.keys(limits.maxArmorPerLocation).find(
      (loc) =>
        condition.currentArmorPerLocation[loc] ===
        limits.maxArmorPerLocation[loc],
    )!;
    expect(intact).toBeDefined();
    saveProgress(access, (body) => {
      const pin = body.unitMaxStates!.alpha;
      return {
        ...body,
        unitMaxStates: {
          ...body.unitMaxStates,
          alpha: {
            ...pin,
            maxArmorPerLocation: {
              ...pin.maxArmorPerLocation,
              [intact]: pin.maxArmorPerLocation[intact] + 1,
            },
          },
        },
      };
    });
    const tampered = facts(access);
    const pinned = titled(tampered.desk, target.title);
    expect(pinned.blocked).toMatch(/assigned design/i);
    expect(pinned.cost).toBe(0);
    await expect(
      executeSoloRequest(access, {
        kind: 'Recover',
        quoteId: pinned.id,
        expected: tampered.desk.head,
      }),
    ).rejects.toThrow();
    expect(facts(access)).toEqual(tampered);
    saveProgress(access, (body) => ({
      ...body,
      unitMaxStates: stocked.body.unitMaxStates,
    }));
    restart();

    const before = facts(access);
    const order = titled(before.desk, target.title);
    const service = before.desk.recovery!.find(
      (q) => q.unitId === 'alpha' && q.kind === 'service',
    )!;
    expect(order.blocked).toBeUndefined();
    expect(order.stock).toEqual([
      {
        partId,
        available: seed,
        use: seed,
        buy: need - seed,
        cost: order.cost,
      },
    ]);
    expect(order.cost).toBe(unitPrice * (need - seed));
    expect(service.id).not.toBe(order.id);

    const command = {
      kind: 'Recover',
      quoteId: order.id,
      expected: before.desk.head,
    } as const;
    await executeSoloRequest(access, command); // Lose this reply.
    restart();
    const after = facts(access);
    expect(after.desk.currentDate).toBe(order.endsOn);
    expect(after.desk.balance).toBe(
      before.desk.balance - order.cost - order.upkeep,
    );
    const known = before.desk.transactions.length;
    expect(after.desk.transactions.slice(0, known)).toEqual(
      before.desk.transactions,
    );
    expect(orderRows(after.desk.transactions.slice(known))).toHaveLength(1);
    expect(soloHeadPosition(after.head)).toBe(
      soloHeadPosition(before.head) + 1,
    );
    // The seeded lot and the purchase are both used up by this target alone.
    expect(after.body.partsInventory ?? []).toEqual(
      (before.body.partsInventory ?? []).filter((lot) => lot.partId !== partId),
    );

    // Exactly one target's tickets closed; every other ticket is untouched.
    const open = new Set(after.desk.repairs.map((t) => t.ticketId));
    const closed = before.desk.repairs.filter((t) => !open.has(t.ticketId));
    const untouched = before.desk.repairs.filter((t) => open.has(t.ticketId));
    expect(closed.length).toBeGreaterThan(0);
    expect(untouched.length).toBeGreaterThan(0);
    expect(after.desk.repairs).toEqual(untouched);
    const { current, limit, key } = poolOf(closed[0]);
    for (const ticket of closed)
      expect(poolOf(ticket)).toEqual(poolOf(closed[0]));

    // Only that target is restored; the remaining damage is kept.
    const was = alpha(before.desk).condition!;
    const now = alpha(after.desk).condition!;
    const max = alpha(after.desk).limits!;
    expect(was[current][key]).toBeLessThan(max[limit][key]);
    expect(now[current]).toEqual({ ...was[current], [key]: max[limit][key] });
    for (const [other] of Object.values(POOLS))
      if (other !== current) expect(now[other]).toEqual(was[other]);
    expect(now.destroyedComponents).toEqual(was.destroyedComponents);
    expect(
      after.desk.recovery!.some(
        (q) => q.unitId === 'alpha' && q.kind === 'service' && !q.blocked,
      ),
    ).toBe(true);

    // The lost reply's retry charges nothing; competing quotes are stale.
    expect(await executeSoloRequest(access, command)).toEqual({
      desk: after.desk,
    });
    const stale: ReadonlyArray<[ISoloRecoveryQuote, ISoloOperationDesk]> = [
      [service, before.desk],
      [target, fought],
      [pinned, tampered.desk],
    ];
    for (const [quote, at] of stale) {
      for (const expected of [at.head, after.desk.head])
        await expect(
          executeSoloRequest(access, {
            kind: 'Recover',
            quoteId: quote.id,
            expected,
          }),
        ).rejects.toThrow();
    }
    expect(facts(access)).toEqual(after);
    expect(applySoloBattle(access, matchId)).toEqual(receipt);
    expect(loadSoloBattle(access, matchId)).toEqual(ended);

    // The next deployment opens with the kept damage, and a retry during it
    // still changes nothing.
    const opened = await launchSoloOperation(
      access,
      prepareSoloOperation(access, nextMission(after.desk, 'after-repair')),
    );
    const player = opened.session.units.find(
      (u) => u.side === GameSide.Player,
    )!;
    expect(player.campaignCondition).toMatchObject({
      heat: 0,
      armor: now.currentArmorPerLocation,
      structure: now.currentStructurePerLocation,
      ammo: now.ammoRemaining,
    });
    const fighting = facts(access);
    restart();
    expect(await executeSoloRequest(access, command)).toEqual({
      desk: fighting.desk,
    });
    expect(facts(access)).toEqual(fighting);
    expect(fighting.desk.balance).toBe(after.desk.balance);
    expect(fighting.desk.transactions).toEqual(after.desk.transactions);
    expect(fighting.desk.repairs).toEqual(after.desk.repairs);
  },
);
