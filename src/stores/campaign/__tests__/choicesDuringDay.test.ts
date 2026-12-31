/**
 * What the player asks for in a co-op campaign. While a day is being saved the
 * choice has to wait, because that save can take back everything done since the
 * day began. Otherwise it is answered once a save that has it is.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageAllocation } from '@/types/campaign/Salvage';

import { DayPhase } from '@/lib/campaign/dayPipeline';
import { PENDING_WRITE_CONFLICT_REASON } from '@/lib/campaign/persistence/campaignPendingWrite';
import { prepareSalvageUnitRecovery } from '@/lib/campaign/salvage/salvageUnitRecovery';
import { loadStarMap } from '@/lib/starmap/starMap';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { mapRawIndexEntry } from '@/services/units/unitIndexMapper';
import { DamageLevel } from '@/types/campaign/Salvage';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  reorderRepairTicketPriority,
  setSalvageItemStatus,
} from '../campaignBayActions';
import { clearLiveCampaign } from '../coopSessionActions';
import { takeLoan } from '../loanActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { useCampaignStore as campaignStore } from '../useCampaignStore';
import {
  battleRosterEntry,
  buildDayWorld,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';
import { jsonResponse } from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

function makeRepairTicket(
  overrides: Partial<IRepairTicket> = {},
): IRepairTicket {
  return {
    ticketId: 'ticket-1',
    unitId: 'unit-atlas',
    kind: 'armor',
    location: 'CT',
    expectedHours: 6,
    partsRequired: [],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-01-01T00:00:00.000Z',
    status: 'queued',
    ...overrides,
  };
}

/** A contract-split salvage allocation whose only candidate goes to the unit. */
function allocationOf(
  candidate: ISalvageAllocation['pool']['candidates'][number],
): ISalvageAllocation {
  const totalValue = candidate.recoveredValue;
  return {
    pool: {
      battleId: candidate.destroyedFromBattle,
      contractId: 'contract-1',
      candidates: [candidate],
      totalEstimatedValue: totalValue,
      hostileTerritory: false,
    },
    employerAward: {
      side: 'employer',
      candidates: [],
      totalValue: 0,
      estimatedRepairCost: 0,
    },
    mercenaryAward: {
      side: 'mercenary',
      candidates: [candidate],
      totalValue,
      estimatedRepairCost: candidate.repairCostEstimate,
    },
    splitMethod: 'contract',
    processed: false,
  };
}

function makeAllocation(): ISalvageAllocation {
  const candidate = {
    source: 'unit' as const,
    recovery: prepareSalvageUnitRecovery(
      {
        unitId: 'enemy-atlas',
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        side: GameSide.Opponent,
        destroyed: true,
        finalStatus: UnitFinalStatus.Destroyed,
        armorRemaining: { CT: 0 },
        internalsRemaining: { CT: 0 },
        destroyedLocations: ['CT'],
        destroyedComponents: [],
        heatEnd: 0,
        ammoRemaining: {},
        pilotState: {
          conscious: true,
          wounds: 0,
          killed: false,
          finalStatus: PilotFinalStatus.Active,
        },
      },
      'match-1',
      '2026-11-07T00:00:00Z',
    ),
    unitId: 'enemy-atlas',
    designation: 'Atlas AS7-D',
    destroyedFromBattle: 'match-1',
    finalStatus: 'destroyed' as const,
    damageLevel: DamageLevel.Heavy,
    originalValue: 8_000_000,
    recoveredValue: 2_000_000,
    recoveryPercentage: 0.25,
    repairCostEstimate: 500_000,
    partId: 'salvage-atlas',
    disposition: 'mercenary' as const,
    status: 'pending' as const,
  };
  return allocationOf(candidate);
}

function makePartAllocation(): ISalvageAllocation {
  const candidate = {
    source: 'part' as const,
    unitId: 'enemy-hunchback',
    designation: 'AC/20',
    destroyedFromBattle: 'match-2',
    finalStatus: 'destroyed' as const,
    damageLevel: DamageLevel.Moderate,
    originalValue: 300_000,
    recoveredValue: 150_000,
    recoveryPercentage: 0.5,
    repairCostEstimate: 0,
    partId: 'ac20',
    location: 'RT',
    disposition: 'mercenary' as const,
    status: 'pending' as const,
  };
  return allocationOf(candidate);
}

const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;

/** Everything these choices change. */
const state = () => ({
  loans: live().loans?.length ?? 0,
  balance: live().finances.balance.amount,
  priorities: live().repairQueue?.map(({ priority }) => priority),
  salvage: Object.values(live().salvageAllocations ?? {}).flatMap(
    ({ mercenaryAward }) =>
      mercenaryAward.candidates.map(({ status }) => status),
  ),
  stores: live().partsInventory?.length ?? 0,
  rosterUnits: useCampaignRosterStore.getState().units.length,
  forceUnits: live().forces.get(live().rootForceId)?.unitIds.length,
});

/** A saved host campaign with work in both bays, whose next save waits. */
async function hostWorld() {
  const world = await buildDayWorld('coop', {
    matchId: 'match-choices',
    date: new Date('3025-06-10T00:00:00Z'),
    processor: {
      id: 'nothing',
      phase: DayPhase.UNITS,
      displayName: 'Nothing',
      process: (campaign) => ({ campaign, events: [] }),
    },
    rosterEntry: battleRosterEntry,
  });
  jest.spyOn(getCanonicalUnitService(), 'getIndex').mockResolvedValue([
    mapRawIndexEntry({
      id: 'atlas-as7-d',
      chassis: 'Atlas',
      model: 'AS7-D',
      tonnage: 100,
      techBase: 'INNER_SPHERE',
      path: 'fixture.json',
    }),
  ]);
  world.store.setState({
    campaign: {
      ...live(),
      options: { ...live().options, useLoanSystem: true, loanLimits: false },
      repairQueue: ['ticket-1', 'ticket-2'].map((ticketId) =>
        makeRepairTicket({ ticketId }),
      ),
      salvageAllocations: {
        'match-1': makeAllocation(),
        'match-2': makePartAllocation(),
      },
    },
  });
  useCampaignPersistenceStore.getState().markDirty();
  await useCampaignPersistenceStore.getState().saveCampaign();
  world.server.holdPuts = true;
  return world;
}

async function dayBeingSaved(world: Awaited<ReturnType<typeof hostWorld>>) {
  const day = world.store.getState().advanceDay();
  while (world.server.heldPuts.length === 0)
    await new Promise((resolve) => setTimeout(resolve, 0));
  return {
    end: async (mode: 'ok' | 'fail') => {
      world.server.holdPuts = false;
      world.server.heldPuts[0](mode);
      return day;
    },
  };
}

const CHOICES = [
  {
    choice: 'taking a loan',
    choose: () =>
      takeLoan({ principal: 100_000, interestRate: 0.1, termDays: 365 }),
    changes: { loans: 1, balance: 100_000 },
  },
  {
    choice: 'the order of repairs',
    choose: () => reorderRepairTicketPriority(['ticket-2', 'ticket-1']),
    changes: { priorities: [1, 0] },
  },
  {
    choice: 'accepting a salvaged part',
    choose: () => setSalvageItemStatus('ac20', 'accepted'),
    changes: { salvage: ['pending', 'accepted'], stores: 1 },
  },
  {
    choice: 'declining salvage',
    choose: () => setSalvageItemStatus('ac20', 'declined'),
    changes: { salvage: ['pending', 'declined'] },
  },
  {
    choice: 'accepting a salvaged unit',
    choose: () => setSalvageItemStatus('salvage-atlas', 'accepted'),
    changes: {
      salvage: ['accepted', 'pending'],
      rosterUnits: 1,
      forceUnits: 1,
    },
  },
];

beforeAll(loadStarMap);
beforeEach(resetDayWorld);
afterEach(resetDayWorld);

it.each(CHOICES)(
  'does not promise $choice when the day is then lost, and takes it afterwards',
  async ({ choose, changes }) => {
    const world = await hostWorld();
    const before = state();
    const day = await dayBeingSaved(world);
    const answer = Promise.resolve(choose());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await day.end('fail')).toBeNull();
    // Whoever was told yes would have to find it done.
    const { applied, reason } = (await answer) as {
      applied: boolean;
      reason?: string;
    };
    expect({ applied, state: state() }).toEqual({
      applied: false,
      state: before,
    });
    expect(reason).toBe('Wait for the campaign clock to finish advancing.');

    expect(await choose()).toEqual({ applied: true });
    expect(state()).toEqual({ ...before, ...changes });
  },
);

it.each(CHOICES)(
  'leaves the saved day alone and takes $choice after it',
  async ({ choose, changes }) => {
    const world = await hostWorld();
    const before = state();
    const day = await dayBeingSaved(world);
    const computed = live();
    expect(await choose()).toMatchObject({ applied: false });
    expect(live()).toBe(computed);
    expect(await day.end('ok')).not.toBeNull();
    expect(state()).toEqual(before);

    expect(await choose()).toEqual({ applied: true });
    expect(state()).toEqual({ ...before, ...changes });
  },
);

/** What the activity log holds of this. The log is shared by all campaigns. */
const logged = () =>
  campaignStore()
    .getState()
    .activityLog.map(({ campaignId, message }) => ({ campaignId, message }));

const REFUSED = {
  applied: false,
  reason: 'MekStation answered with error 500',
};

type Reply = 'ok' | 'lost' | 401 | 500;

/** Answers the next saves so, and any after them with 'ok'. A 'lost' one is stored. */
function answerSaves(...replies: Reply[]) {
  const serve = global.fetch;
  const sent = { saves: 0 };
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.method !== 'PUT') return serve(url as string, init);
    sent.saves += 1;
    const next = replies.shift() ?? 'ok';
    if (next === 500) return jsonResponse(500, {});
    if (next === 401)
      return jsonResponse(401, {
        error: 'refused',
        kind: 'refused',
        code: 'HOST_SESSION_EXPIRED',
        reason: 'expired',
        matchId: 'match-choices',
      });
    const response = await serve(url as string, init);
    if (next === 'lost') throw new TypeError('Failed to fetch');
    return response;
  }) as unknown as typeof fetch;
  return sent;
}

/** Everything happens at `moment`, until the test moves it. Timers still run. */
function stopTheClock(moment = '2026-12-31T12:00:00.000Z') {
  jest.useFakeTimers({
    now: new Date(moment),
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
      'nextTick',
      'queueMicrotask',
      'performance',
      'hrtime',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
    ],
  });
}
afterEach(() => jest.useRealTimers());

const NO_ANSWER = { applied: false, reason: 'MekStation did not answer' };
const TAKEN_BACK = {
  applied: false,
  reason: 'An earlier co-op save failed. Try this change again.',
};
const SIGN_IN = {
  applied: false,
  reason: 'refused. Check the save status before you try again.',
};
/** True whether the server's copy was opened or waits for the player's choice. */
const NEWER_COPY = {
  applied: false,
  reason:
    'The server has a newer copy of this campaign. Check the save status and the campaign before you try again.',
};

/** What the server has of these choices. */
const stored = ({ server }: Awaited<ReturnType<typeof hostWorld>>) => {
  const body = server.record?.body as unknown as ICampaignWithCommand;
  return {
    loans: body.loans?.length ?? 0,
    priorities: body.repairQueue?.map(({ priority }) => priority),
    salvage: Object.values(body.salvageAllocations ?? {}).flatMap(
      ({ mercenaryAward }) =>
        mercenaryAward.candidates.map(({ status }) => status),
    ),
    stores: body.partsInventory?.length ?? 0,
  };
};

/** A salvaged unit joins the roster too, so it is saved as a trade. */
const SAVED_ALONE = CHOICES.filter(
  ({ changes }) => !('rosterUnits' in changes),
);

describe.each(SAVED_ALONE)(
  '$choice, by its own save',
  ({ choose, changes }) => {
    const isLoan = 'loans' in changes;
    const entries = (campaignId: string) =>
      isLoan
        ? [{ campaignId, message: 'Loan disbursement: 100,000 C-bills' }]
        : [];

    /** The choice made, with its save on the way to the server. */
    async function chosen(world: Awaited<ReturnType<typeof hostWorld>>) {
      const answer = Promise.resolve(choose());
      while (world.server.heldPuts.length === 0)
        await new Promise((resolve) => setTimeout(resolve, 0));
      return async (mode: 'ok' | 'fail') => {
        world.server.holdPuts = false;
        world.server.heldPuts[0](mode);
        return answer;
      };
    }

    it('says no when the save is refused, and yes when it is tried again', async () => {
      const world = await hostWorld();
      const before = state();
      const { id } = live();
      const log = logged();
      expect(await (await chosen(world))('fail')).toEqual(REFUSED);
      expect(state()).toEqual(before);
      expect(logged()).toEqual(log);

      expect(await choose()).toEqual({ applied: true });
      expect(state()).toEqual({ ...before, ...changes });
      expect(logged()).toEqual([...entries(id), ...log]);
    });

    it.each([
      ['the same moment', 0],
      ['a moment later', 1],
    ])(
      'happens once when the answer is lost and it is tried again at %s',
      async (_when, later) => {
        const world = await hostWorld();
        world.server.holdPuts = false;
        const { id } = live();
        const before = state();
        const log = logged();
        stopTheClock();
        answerSaves('lost');
        expect(await choose()).toEqual(NO_ANSWER);
        expect(state()).toEqual(before);
        jest.setSystemTime(Date.now() + later);
        // The server knows the same change again, but not a part stored a
        // moment later: it opens the copy that has the first one.
        expect(await choose()).toEqual(
          'stores' in changes && later > 0 ? NEWER_COPY : { applied: true },
        );
        expect(state()).toEqual({ ...before, ...changes });
        expect(stored(world)).toMatchObject({ loans: isLoan ? 1 : 0 });
        expect(logged()).toEqual([...entries(id), ...log]);
      },
    );

    describe('while other saves wait in the queue', () => {
      const other = isLoan ? CHOICES[1] : CHOICES[0];
      const both = { ...other.changes, ...changes };
      const {
        rosterUnits: _r,
        forceUnits: _f,
        balance: _b,
        ...kept
      } = {
        rosterUnits: 0,
        forceUnits: 0,
        balance: 0,
        ...both,
      };
      const allEntries = (campaignId: string) =>
        'loans' in both
          ? [{ campaignId, message: 'Loan disbursement: 100,000 C-bills' }]
          : [];

      it.each([500, 401, 'lost'] as const)(
        'is done when an earlier save stored it, and its own would end in %s',
        async (own) => {
          const world = await hostWorld();
          const { id } = live();
          const before = state();
          const log = logged();
          // A slow save, and then two choices before it is answered.
          void world.store.getState().updateCampaign({ name: 'Renamed' });
          while (world.server.heldPuts.length === 0)
            await new Promise((resolve) => setTimeout(resolve, 0));
          world.server.holdPuts = false;
          answerSaves('ok', own);
          const answers = [other.choose(), choose()];
          world.server.heldPuts[0]('ok');

          expect(await Promise.all(answers)).toEqual([
            { applied: true },
            { applied: true },
          ]);
          expect(state()).toEqual({ ...before, ...both });
          expect(stored(world)).toMatchObject(kept);
          expect(logged()).toEqual([...allEntries(id), ...log]);
          expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
        },
      );

      it('is not done when the save that had it was refused, and once when it is tried again', async () => {
        const world = await hostWorld();
        world.server.holdPuts = false;
        const { id } = live();
        const before = state();
        const log = logged();
        answerSaves(500);
        expect(await Promise.all([other.choose(), choose()])).toEqual([
          REFUSED,
          TAKEN_BACK,
        ]);
        expect(state()).toEqual(before);
        expect(logged()).toEqual(log);

        expect(await choose()).toEqual({ applied: true });
        expect(state()).toEqual({ ...before, ...changes });
        expect(logged()).toEqual([...entries(id), ...log]);
      });

      it('is there once when that save was stored, but its answer was lost', async () => {
        const world = await hostWorld();
        world.server.holdPuts = false;
        const { id } = live();
        const before = state();
        const log = logged();
        stopTheClock();
        answerSaves('lost');
        expect(await Promise.all([other.choose(), choose()])).toEqual([
          NO_ANSWER,
          TAKEN_BACK,
        ]);
        expect(state()).toEqual(before);

        expect(await choose()).toEqual(NEWER_COPY);
        expect(state()).toEqual({ ...before, ...both });
        expect(stored(world)).toMatchObject(kept);
        expect(logged()).toEqual([...allEntries(id), ...log]);
      });

      it('is there once when its own save was refused and the next one has it', async () => {
        const world = await hostWorld();
        world.server.holdPuts = false;
        const { id } = live();
        const before = state();
        const log = logged();
        answerSaves(401);
        expect(await Promise.all([choose(), other.choose()])).toEqual([
          SIGN_IN,
          { applied: true },
        ]);
        expect(state()).toEqual({ ...before, ...both });
        expect(stored(world)).toMatchObject(kept);
        expect(logged()).toEqual([...allEntries(id), ...log]);
      });

      it('is done when its campaign was left after that save had it', async () => {
        const world = await hostWorld();
        const { id } = live();
        const answers = Promise.all([other.choose(), choose()]);
        while (world.server.heldPuts.length === 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
        world.store.getState().switchCampaign({ ...live(), id: 'another' });
        const open = live();
        world.server.holdPuts = false;
        world.server.heldPuts[0]('ok');
        expect(await answers).toEqual([{ applied: true }, { applied: true }]);
        expect(live()).toBe(open);
        expect(stored(world)).toMatchObject(kept);
        expect(logged()).toEqual(allEntries(id));
      });

      it('sends a choice made after the last stored copy', async () => {
        const world = await hostWorld();
        const { id } = live();
        const before = state();
        const log = logged();
        const first = other.choose();
        while (world.server.heldPuts.length === 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
        const second = choose();
        world.server.holdPuts = false;
        const sent = answerSaves(500);
        world.server.heldPuts[0]('ok');
        expect(await first).toEqual({ applied: true });
        expect(await second).toEqual(REFUSED);
        expect(sent.saves).toBe(1);
        expect(state()).toEqual({ ...before, ...other.changes });
        expect(logged()).toEqual([
          ...('loans' in other.changes ? allEntries(id) : []),
          ...log,
        ]);
      });
    });

    it('is taken at once in a solo campaign, and logged once', async () => {
      const world = await hostWorld();
      world.server.holdPuts = false;
      world.store.setState({ campaign: { ...live(), coopSession: undefined } });
      const { id } = live();
      const before = state();
      const log = logged();
      expect(choose()).toEqual({ applied: true });
      expect(state()).toEqual({ ...before, ...changes });
      await useCampaignPersistenceStore.getState().saveCampaign();
      expect(logged()).toEqual([...entries(id), ...log]);
    });

    it.each(['ok', 'fail'] as const)(
      'belongs to its campaign when another one is open at the answer (%s)',
      async (mode) => {
        const world = await hostWorld();
        const { id } = live();
        const end = await chosen(world);
        world.store.getState().switchCampaign({ ...live(), id: 'another' });
        const other = live();
        expect(await end(mode)).toEqual(
          mode === 'ok' ? { applied: true } : REFUSED,
        );
        expect(live()).toBe(other);
        expect(logged()).toEqual(mode === 'ok' ? entries(id) : []);
      },
    );

    it('is lost with the day that was started on it', async () => {
      const world = await hostWorld();
      const before = state();
      const { currentDate } = live();
      const end = await chosen(world);
      const day = world.store.getState().advanceDay();
      expect((await end('fail')).applied).toBe(false);
      expect(await day).toBeNull();
      expect(state()).toEqual(before);
      expect(live().currentDate).toEqual(currentDate);
    });

    it('is not for a guest', async () => {
      const world = await hostWorld();
      world.store.setState({
        campaign: {
          ...live(),
          coopSession: { ...live().coopSession!, mode: 'guest' },
        },
      });
      const before = live();
      expect(await choose()).toMatchObject({ applied: false });
      expect(live()).toBe(before);
      expect(world.server.heldPuts).toEqual([]);
    });
  },
);

it('has the player check a loan while the host has to sign in again', async () => {
  const world = await hostWorld();
  world.server.holdPuts = false;
  const before = state();
  answerSaves(401, 401, 401);
  expect(await CHOICES[0].choose()).toEqual(SIGN_IN);
  expect(state()).toEqual(before);
  expect(logged()).toEqual([]);

  // A second edit meanwhile keeps the loan, unsaved. Another one would be a
  // second loan.
  const loan = CHOICES[0].choose();
  expect(await CHOICES[1].choose()).toEqual(SIGN_IN);
  expect(await loan).toEqual(SIGN_IN);
  expect(state().loans).toBe(1);
  expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
});

it('logs a loan once that a later day stored after its own save was refused', async () => {
  const world = await hostWorld();
  world.server.holdPuts = false;
  const { id } = live();
  answerSaves(401);
  const loan = CHOICES[0].choose();
  const day = world.store.getState().advanceDay();
  expect(await loan).toEqual(SIGN_IN);
  expect(await day).not.toBeNull();
  expect(stored(world).loans).toBe(1);
  const entry = {
    campaignId: id,
    message: 'Loan disbursement: 100,000 C-bills',
  };
  expect(logged().filter(({ message }) => /Loan/.test(message))).toEqual([
    entry,
  ]);
  expect(
    campaignStore()
      .getState()
      .activityLog.find(({ message }) => message === entry.message),
  ).toMatchObject({ campaignDate: '3025-06-10' });
});

it('logs a loan once when the day after its lost answer finds it on the server', async () => {
  const world = await hostWorld();
  world.server.holdPuts = false;
  answerSaves('lost');
  expect(await CHOICES[0].choose()).toEqual(NO_ANSWER);
  await world.store.getState().advanceDay();
  expect(state().loans).toBe(1);
  expect(logged().filter(({ message }) => /Loan/.test(message))).toHaveLength(
    1,
  );
});

it.each(SAVED_ALONE)(
  'does not say that a copy is open which waits for the player: $choice',
  async ({ choose }) => {
    const world = await hostWorld();
    const before = state();
    const record = world.server.record!;
    useCampaignPersistenceStore.setState({
      saveState: 'conflict',
      conflictServerRecord: { ...record, version: 9 },
      saveConflict: { reason: PENDING_WRITE_CONFLICT_REASON },
    } as never);
    expect(await choose()).toEqual(NEWER_COPY);
    expect(state()).toEqual(before);
    expect(world.server.heldPuts).toEqual([]);
    expect(logged()).toEqual([]);
  },
);

it.each([false, true])(
  "does not give a waiting save the next visit's receipt after a reset (reopen %s)",
  async (reopen) => {
    const world = await hostWorld();
    const original = live();
    const persistence = useCampaignPersistenceStore;
    const sending = persistence.getState().saveCampaign();
    while (world.server.heldPuts.length === 0)
      await new Promise((resolve) => setTimeout(resolve, 0));

    world.store.setState({ campaign: { ...original, name: 'First visit' } });
    persistence.getState().markDirty();
    const waiting = persistence.getState().saveCampaign();

    // A reset starts a new queue while the first request is still in flight.
    clearLiveCampaign();
    world.store
      .getState()
      .switchCampaign(reopen ? original : { ...original, id: 'another' });
    world.store.setState({ campaign: { ...live(), name: 'Second visit' } });
    world.server.holdPuts = false;
    world.server.record = null;
    persistence.getState().markDirty();
    const next = await persistence.getState().saveCampaign();
    expect(next).toMatchObject({
      status: 'saved',
      record: { body: { name: 'Second visit' } },
    });
    world.server.heldPuts[0]('fail');
    await sending;
    expect(await waiting).toMatchObject({ status: 'error' });
    expect(live().name).toBe('Second visit');
    expect(world.server.record).toMatchObject({
      body: { name: 'Second visit' },
    });
  },
);

describe('a loan queued before the trade that saves it', () => {
  async function storedByTrade(next: Reply) {
    const world = await hostWorld();
    const rename = world.store.getState().updateCampaign({ name: 'Renamed' });
    while (!world.server.heldPuts.length)
      await new Promise((resolve) => setTimeout(resolve, 0));
    world.server.holdPuts = false;
    const sent = answerSaves('ok', next);
    const loan = Promise.resolve(CHOICES[0].choose());
    const unit = Promise.resolve(CHOICES[4].choose());
    // The salvaged unit reaches the roster after its design has loaded.
    for (let i = 0; i < 200 && state().rosterUnits === 0; i += 1)
      await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state().rosterUnits).toBe(1);
    world.server.heldPuts[0]('ok');
    const [borrowed, salvaged] = await Promise.all([loan, unit]);
    await rename;
    return { world, borrowed, salvaged, sent };
  }

  it.each(['ok', 500, 401] as const)(
    'answers from the trade without resending the loan (next reply %s)',
    async (next) => {
      const { world, borrowed, salvaged, sent } = await storedByTrade(next);
      expect([borrowed, salvaged]).toEqual([
        { applied: true },
        { applied: true },
      ]);
      expect(stored(world).loans).toBe(1);
      expect(state().loans).toBe(1);
      expect(
        logged().filter(({ message }) => /Loan/.test(message)),
      ).toHaveLength(1);
      expect(sent.saves).toBe(1);
    },
  );

  it('never invites a retry that would borrow twice', async () => {
    const { world, borrowed } = await storedByTrade(500);
    if (!borrowed.applied) await CHOICES[0].choose();
    expect(stored(world).loans).toBe(1);
    expect(borrowed).toEqual({ applied: true });
  });

  it('leaves an edit made after the copy pending until the next save', async () => {
    const world = await hostWorld();
    const repair = Promise.resolve(CHOICES[1].choose());
    const loan = Promise.resolve(CHOICES[0].choose());
    while (!world.server.heldPuts.length)
      await new Promise((resolve) => setTimeout(resolve, 0));
    world.store.setState({ campaign: { ...live(), name: 'Later' } });
    const persistence = useCampaignPersistenceStore;
    persistence.getState().markDirty();
    world.server.holdPuts = false;
    world.server.heldPuts[0]('ok');
    expect(await Promise.all([repair, loan])).toEqual([
      { applied: true },
      { applied: true },
    ]);
    expect(persistence.getState().dirty).toBe(true);
    expect(live().name).toBe('Later');
    expect(world.server.record?.body.name).not.toBe('Later');
    expect((await persistence.getState().saveCampaign()).status).toBe('saved');
    expect(world.server.record?.body.name).toBe('Later');
    expect(stored(world).loans).toBe(1);
  });
});
