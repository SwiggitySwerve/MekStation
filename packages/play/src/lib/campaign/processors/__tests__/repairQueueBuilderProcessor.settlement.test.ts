/**
 * Settlement repair-queue owner: tickets built from the current full
 * deficit must not queue or charge work that active tickets from an
 * earlier match already cover.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IRepairTicket,
  RepairTicketStatus,
} from '@/types/campaign/RepairTicket';
import type {
  IDestroyedComponent,
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { Money } from '@/types/campaign/Money';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import type { ICampaignWithBattleState } from '../planBattleOutcome';

import {
  processSettlementRepairQueue,
  repairQueueBuilderProcessor,
} from '../repairQueueBuilderProcessor';

const DAY_1 = new Date('3025-01-02T00:00:00.000Z');
const DAY_2 = new Date('3025-01-09T00:00:00.000Z');
const UNIT = 'bravo';
const OTHER = 'charlie';

const MAX: IUnitMaxState = {
  unitId: UNIT,
  maxArmorPerLocation: { RL: 26, LT: 18, CT: 25 },
  maxStructurePerLocation: { RL: 17, LT: 12, CT: 18 },
  maxAmmoPerBin: { 'lrm-a': 8, 'lrm-b': 8, 'srm-c': 15 },
};

function fullState(unitId = UNIT): IUnitCombatState {
  return {
    unitId,
    currentArmorPerLocation: { ...MAX.maxArmorPerLocation },
    currentStructurePerLocation: { ...MAX.maxStructurePerLocation },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: { ...MAX.maxAmmoPerBin },
    combatReady: true,
    lastCombatOutcomeId: null,
    lastUpdated: null,
  };
}

/** Campaign #055 after D1: right leg stripped and all three bins empty. */
function afterDuel1(): IUnitCombatState {
  const full = fullState();
  return {
    ...full,
    currentArmorPerLocation: { ...full.currentArmorPerLocation, RL: 0 },
    ammoRemaining: { 'lrm-a': 0, 'lrm-b': 0, 'srm-c': 0 },
  };
}

function component(
  location: string,
  slot: number,
  name: string,
): IDestroyedComponent {
  return { location, slot, name, componentType: 'weapon', destroyedAt: 'd1' };
}

function baseCampaign(state: IUnitCombatState): ICampaignWithBattleState {
  return {
    id: 'camp-055',
    name: 'Campaign 055',
    currentDate: DAY_1,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'force-root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: DAY_1.toISOString(),
    updatedAt: DAY_1.toISOString(),
    unitCombatStates: { [state.unitId]: state },
    unitMaxStates: { [UNIT]: MAX, [OTHER]: { ...MAX, unitId: OTHER } },
  };
}

/** Player deltas for roster units, with the manifest that names them. */
function playerUnits(unitIds: readonly string[]) {
  return {
    unitDeltas: unitIds.map((unitId) => ({ unitId, side: GameSide.Player })),
    unitManifest: Object.fromEntries(
      unitIds.map((unitId) => [unitId, { rosterUnitId: unitId }]),
    ),
  };
}

/** Mirrors planSoloSettlement: only the newest outcome, nothing pending. */
function settlementInput(
  campaign: ICampaignWithBattleState,
  matchId: string,
  state?: IUnitCombatState,
  unitIds: readonly string[] = [UNIT],
): ICampaign {
  return {
    ...campaign,
    ...(state
      ? {
          unitCombatStates: {
            ...campaign.unitCombatStates,
            [state.unitId]: state,
          },
        }
      : {}),
    pendingBattleOutcomes: [],
    recentlyAppliedOutcomes: [{ matchId, ...playerUnits(unitIds) }],
  } as unknown as ICampaign;
}

function settle(
  campaign: ICampaignWithBattleState,
  matchId: string,
  state?: IUnitCombatState,
  date = DAY_2,
) {
  const result = processSettlementRepairQueue(
    settlementInput(campaign, matchId, state),
    date,
  );
  return {
    result,
    campaign: result.campaign as ICampaignWithBattleState,
    queue: (result.campaign as ICampaignWithBattleState).repairQueue ?? [],
  };
}

function summary(queue: readonly IRepairTicket[]): string[] {
  return queue.map(
    (t) =>
      `${t.matchId}|${t.kind}|${t.location ?? t.ammoBinId}|${t.componentName ?? ''}|${t.pointsToRestore ?? ''}|${t.status}`,
  );
}

function withStatus(
  queue: readonly IRepairTicket[],
  status: RepairTicketStatus,
  extra: Partial<IRepairTicket> = {},
): IRepairTicket[] {
  return queue.map((t) => ({ ...t, status, ...extra }));
}

describe('processSettlementRepairQueue', () => {
  const duel1 = () =>
    settle(baseCampaign(afterDuel1()), 'd1', undefined, DAY_1);

  it('matches the day processor exactly for an isolated first match', () => {
    const state: IUnitCombatState = {
      ...afterDuel1(),
      currentStructurePerLocation: { RL: 9, LT: 12, CT: 18 },
      destroyedComponents: [
        component('RL', 2, 'Hip'),
        component('LT', 3, 'LRM 15'),
      ],
    };
    const campaign = baseCampaign(state);
    const input = settlementInput(campaign, 'd1');
    const viaSettlement = processSettlementRepairQueue(input, DAY_1);
    const viaDay = repairQueueBuilderProcessor.process(input, DAY_1);
    expect(viaSettlement).toEqual(viaDay);
    expect(summary(viaSettlement.campaign.repairQueue ?? [])).toHaveLength(7);
  });

  it('queues nothing for a second match with no new unit damage (#055)', () => {
    const first = duel1();
    expect(summary(first.queue)).toEqual([
      'd1|armor|RL||26|queued',
      'd1|ammo|lrm-a||8|queued',
      'd1|ammo|lrm-b||8|queued',
      'd1|ammo|srm-c||15|queued',
    ]);
    const second = settle(first.campaign, 'd2');
    expect(second.queue).toBe(first.queue);
    expect(second.result.events).toEqual([]);
    expect(second.queue.filter((t) => t.matchId === 'd2')).toEqual([]);
  });

  it('the day processor queues nothing twice when a second battle adds no damage', () => {
    const first = duel1();
    const second = repairQueueBuilderProcessor.process(
      settlementInput(first.campaign, 'd2'),
      DAY_2,
    );
    expect((second.campaign as ICampaignWithBattleState).repairQueue).toBe(
      first.queue,
    );
  });

  it('the day processor cancels the overlap an older save stacked up', () => {
    const first = duel1();
    // What the old day path queued: every shortage again under the new match.
    const stacked = [
      ...first.queue,
      ...first.queue.map((t) => ({
        ...t,
        matchId: 'd2',
        ticketId: t.ticketId.replace('ticket-d1-', 'ticket-d2-'),
      })),
    ];
    const manual: IRepairTicket = {
      ...first.queue[0],
      ticketId: 'manual-1',
      matchId: null,
      source: 'manual',
    };
    const campaign = {
      ...first.campaign,
      repairQueue: [...stacked, manual],
    };
    const day = repairQueueBuilderProcessor.process(
      settlementInput(campaign, 'd2'),
      DAY_2,
    ).campaign as ICampaignWithBattleState;
    expect(summary(day.repairQueue ?? [])).toEqual([
      'd1|armor|RL||26|cancelled',
      'd1|ammo|lrm-a||8|cancelled',
      'd1|ammo|lrm-b||8|cancelled',
      'd1|ammo|srm-c||15|cancelled',
      'd2|armor|RL||26|queued',
      'd2|ammo|lrm-a||8|queued',
      'd2|ammo|lrm-b||8|queued',
      'd2|ammo|srm-c||15|queued',
      'null|armor|RL||26|queued',
    ]);
    expect(
      (
        repairQueueBuilderProcessor.process(day, DAY_2)
          .campaign as ICampaignWithBattleState
      ).repairQueue,
    ).toBe(day.repairQueue);
  });

  it('the day processor cancels the work on a wreck left to the enemy', () => {
    const first = duel1();
    const [unitId, state] = Object.entries(first.campaign.unitCombatStates)[0];
    const lost = (mark: Partial<typeof state>) =>
      repairQueueBuilderProcessor.process(
        {
          ...first.campaign,
          repairQueue: first.queue,
          unitCombatStates: {
            [unitId]: { ...state, combatReady: false, ...mark },
          },
        } as ICampaign,
        DAY_2,
      ).campaign as ICampaignWithBattleState;
    const statuses = (campaign: ICampaignWithBattleState) =>
      new Set(campaign.repairQueue?.map(({ status }) => status));
    expect(statuses(lost({ leftOnField: true }))).toEqual(
      new Set(['cancelled']),
    );
    expect(statuses(lost({}))).toEqual(new Set(['queued']));
  });

  it('the day processor leaves a lone ticket whose damage no longer shows', () => {
    const first = duel1();
    const repaired = {
      ...first.campaign,
      unitCombatStates: {
        [UNIT]: {
          ...afterDuel1(),
          currentArmorPerLocation: MAX.maxArmorPerLocation,
        },
      },
    };
    const day = repairQueueBuilderProcessor.process(repaired, DAY_2)
      .campaign as ICampaignWithBattleState;
    expect(day.repairQueue).toBe(first.queue);
  });

  it('the day processor keeps the tickets of two battles that split one shortage', () => {
    const first = duel1();
    const worse: IUnitCombatState = {
      ...afterDuel1(),
      currentArmorPerLocation: { RL: 0, LT: 10, CT: 25 },
    };
    const second = repairQueueBuilderProcessor.process(
      settlementInput(first.campaign, 'd2', worse),
      DAY_2,
    ).campaign as ICampaignWithBattleState;
    expect(summary(second.repairQueue ?? [])).toEqual([
      ...summary(first.queue),
      'd2|armor|LT||8|queued',
    ]);
  });

  it('queues exactly the additional work when the deficit grows', () => {
    const worse: IUnitCombatState = {
      ...afterDuel1(),
      currentArmorPerLocation: { RL: 0, LT: 11, CT: 25 },
      currentStructurePerLocation: { RL: 13, LT: 12, CT: 18 },
    };
    // Ammo cannot fall below zero, so grow a bin deficit by raising D1's
    // remaining rounds first: D1 commits 5 of lrm-a, D2 empties it.
    const partial = settle(
      baseCampaign({
        ...afterDuel1(),
        ammoRemaining: { 'lrm-a': 3, 'lrm-b': 0, 'srm-c': 0 },
      }),
      'd1',
      undefined,
      DAY_1,
    );
    const second = settle(partial.campaign, 'd2', worse);
    expect(summary(second.queue.filter((t) => t.matchId === 'd2'))).toEqual([
      'd2|armor|LT||7|queued',
      'd2|structure|RL||4|queued',
      'd2|ammo|lrm-a||3|queued',
    ]);
    const lt = second.queue.find(
      (t) => t.matchId === 'd2' && t.kind === 'armor',
    )!;
    expect(lt.expectedHours).toBeCloseTo(0.7);
    expect(lt.partsRequired).toEqual([
      { partId: 'standard-armor-pt', quantity: 7, matched: false },
    ]);
    const ammo = second.queue.find(
      (t) => t.matchId === 'd2' && t.kind === 'ammo',
    )!;
    expect(ammo.partsRequired).toEqual([
      { partId: 'ammo-lrm-a', quantity: 3, matched: false },
    ]);
    // Unchanged outstanding work from D1 stays exactly as it was.
    expect(second.queue.slice(0, partial.queue.length)).toEqual(partial.queue);
  });

  it.each(['in-progress', 'parts-needed', 'queued'] as const)(
    'treats %s tickets as committed work',
    (status) => {
      const first = duel1();
      const committed: ICampaignWithBattleState = {
        ...first.campaign,
        repairQueue: withStatus(first.queue, status, { remainingHours: 0.2 }),
      };
      const unchanged = settle(committed, 'd2');
      expect(unchanged.queue).toBe(committed.repairQueue);
      const grown = settle(committed, 'd2', {
        ...afterDuel1(),
        currentArmorPerLocation: { RL: 0, LT: 16, CT: 25 },
      });
      expect(summary(grown.queue.filter((t) => t.matchId === 'd2'))).toEqual([
        'd2|armor|LT||2|queued',
      ]);
      expect(grown.queue.slice(0, 4)).toEqual(committed.repairQueue);
    },
  );

  it('re-queues fresh damage after the earlier tickets completed', () => {
    const first = duel1();
    const completed: ICampaignWithBattleState = {
      ...first.campaign,
      repairQueue: withStatus(first.queue, 'completed', { remainingHours: 0 }),
    };
    // Repairs restored the unit; D2 strips 6 points from RL again.
    const fresh = {
      ...fullState(),
      currentArmorPerLocation: { RL: 20, LT: 18, CT: 25 },
    };
    const second = settle(completed, 'd2', fresh);
    expect(summary(second.queue.filter((t) => t.matchId === 'd2'))).toEqual([
      'd2|armor|RL||6|queued',
    ]);
    expect(second.queue.slice(0, 4)).toEqual(completed.repairQueue);
  });

  it('cancelled tickets commit no work, so the open deficit is queued again', () => {
    const first = duel1();
    const cancelled: ICampaignWithBattleState = {
      ...first.campaign,
      repairQueue: withStatus(first.queue, 'cancelled'),
    };
    const second = settle(cancelled, 'd2');
    expect(summary(second.queue.filter((t) => t.matchId === 'd2'))).toEqual([
      'd2|armor|RL||26|queued',
      'd2|ammo|lrm-a||8|queued',
      'd2|ammo|lrm-b||8|queued',
      'd2|ammo|srm-c||15|queued',
    ]);
  });

  it('keeps distinct components and bins apart', () => {
    const d1State: IUnitCombatState = {
      ...afterDuel1(),
      ammoRemaining: { 'lrm-a': 0, 'lrm-b': 8, 'srm-c': 15 },
      destroyedComponents: [component('RA', 3, 'Medium Laser')],
    };
    const first = settle(baseCampaign(d1State), 'd1', undefined, DAY_1);
    const second = settle(first.campaign, 'd2', {
      ...d1State,
      ammoRemaining: { 'lrm-a': 0, 'lrm-b': 2, 'srm-c': 15 },
      // Same name in another location first: only the RA laser is covered.
      destroyedComponents: [
        component('LA', 3, 'Medium Laser'),
        component('RA', 3, 'Medium Laser'),
        component('RA', 4, 'Medium Laser'),
        component('RA', 5, 'PPC'),
      ],
    });
    expect(summary(second.queue.filter((t) => t.matchId === 'd2'))).toEqual([
      'd2|component|LA|Medium Laser||parts-needed',
      'd2|component|RA|Medium Laser||parts-needed',
      'd2|component|RA|PPC||parts-needed',
      'd2|ammo|lrm-b||6|queued',
    ]);
    expect(
      second.queue.find(
        (t) =>
          t.matchId === 'd2' &&
          t.location === 'RA' &&
          t.componentName === 'Medium Laser',
      )!.ticketId,
    ).toBe('ticket-d2-bravo-component-RA-Medium Laser-4');
  });

  it('does not let armor cover structure or another unit cover this one', () => {
    const otherTicket: IRepairTicket = {
      ticketId: 'other-rl',
      unitId: OTHER,
      kind: 'structure',
      location: 'RL',
      pointsToRestore: 4,
      expectedHours: 2,
      partsRequired: [],
      source: 'combat',
      matchId: 'd1',
      createdAt: DAY_1.toISOString(),
      status: 'queued',
    };
    const first = duel1();
    const campaign = {
      ...first.campaign,
      repairQueue: [...first.queue, otherTicket],
    };
    const second = settle(campaign, 'd2', {
      ...afterDuel1(),
      currentStructurePerLocation: { RL: 13, LT: 12, CT: 18 },
    });
    expect(summary(second.queue.filter((t) => t.matchId === 'd2'))).toEqual([
      'd2|structure|RL||4|queued',
    ]);
  });

  it('counts manual and maintenance tickets as committed work', () => {
    const manual: IRepairTicket = {
      ticketId: 'manual-rl',
      unitId: UNIT,
      kind: 'armor',
      location: 'RL',
      pointsToRestore: 10,
      expectedHours: 1,
      partsRequired: [
        { partId: 'standard-armor-pt', quantity: 10, matched: false },
      ],
      source: 'manual',
      matchId: null,
      createdAt: DAY_1.toISOString(),
      status: 'queued',
    };
    const campaign = { ...baseCampaign(afterDuel1()), repairQueue: [manual] };
    const result = settle(campaign, 'd1', undefined, DAY_1);
    expect(summary(result.queue)).toEqual([
      'null|armor|RL||10|queued',
      'd1|armor|RL||16|queued',
      'd1|ammo|lrm-a||8|queued',
      'd1|ammo|lrm-b||8|queued',
      'd1|ammo|srm-c||15|queued',
    ]);
  });

  it('keeps parts already matched on committed work and queues only new work', () => {
    const queued = duel1();
    // The first ticket already holds its parts, as a saved ticket can.
    const held = queued.queue.map((ticket, index) =>
      index === 0
        ? {
            ...ticket,
            partsRequired: ticket.partsRequired.map((part) => ({
              ...part,
              matched: true,
              matchedFromInventoryId: 'inv-armor',
            })),
          }
        : ticket,
    );
    const first = {
      queue: held,
      campaign: { ...queued.campaign, repairQueue: held },
    };
    const unchanged = settle(first.campaign, 'd2');
    expect(unchanged.queue).toBe(first.queue);
    const grown = settle(first.campaign, 'd2', {
      ...afterDuel1(),
      currentArmorPerLocation: { RL: 0, LT: 14, CT: 25 },
    });
    expect(grown.queue.slice(0, 4)).toEqual(first.queue);
    expect(grown.queue.filter((t) => t.matchId === 'd2')).toEqual([
      expect.objectContaining({
        kind: 'armor',
        location: 'LT',
        pointsToRestore: 4,
        partsRequired: [
          { partId: 'standard-armor-pt', quantity: 4, matched: false },
        ],
      }),
    ]);
  });

  it('is idempotent for a repeated outcome and across repeated matches', () => {
    const first = duel1();
    const worse = {
      ...afterDuel1(),
      currentArmorPerLocation: { RL: 0, LT: 15, CT: 25 },
    };
    const second = settle(first.campaign, 'd2', worse);
    const repeated = settle(second.campaign, 'd2');
    expect(repeated.queue).toBe(second.queue);
    expect(repeated.result.events).toEqual([]);
    const third = settle(second.campaign, 'd3');
    expect(third.queue).toBe(second.queue);
    expect(summary(second.queue.filter((t) => t.matchId === 'd2'))).toEqual([
      'd2|armor|LT||3|queued',
    ]);
  });

  it('does not double-queue when two outcomes in one call share a unit', () => {
    const campaign = {
      ...baseCampaign(afterDuel1()),
      pendingBattleOutcomes: [],
      recentlyAppliedOutcomes: [
        { matchId: 'd1', ...playerUnits([UNIT]) },
        { matchId: 'd2', ...playerUnits([UNIT]) },
      ],
    } as unknown as ICampaign;
    const result = processSettlementRepairQueue(campaign, DAY_2);
    const queue =
      (result.campaign as ICampaignWithBattleState).repairQueue ?? [];
    expect(queue.map((t) => t.matchId)).toEqual(['d1', 'd1', 'd1', 'd1']);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].data).toEqual({ matchId: 'd1', ticketCount: 4 });
  });
});
