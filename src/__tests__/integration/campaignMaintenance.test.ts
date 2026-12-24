/**
 * Regular maintenance through the live campaign store and its real day step:
 * quality moves, a repeated day counts once, and checks take repair time.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { createMaintenanceProcessor } from '@/lib/campaign/maintenance/maintenanceProcessor';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

const live = (): ICampaign => campaignStore().getState().campaign!;
const DAY = new Date('3025-01-02T00:00:00.000Z');

function seed(
  options: Partial<ICampaign['options']>,
  unitIds: readonly string[] = ['unit-1'],
  updates: Partial<ICampaign> = {},
): void {
  const store = campaignStore();
  store.getState().createCampaign('Bay', 'mercenary');
  const root = live().forces.get(live().rootForceId)!;
  store
    .getState()
    .getForcesStore()!
    .getState()
    .addForce({ ...root, unitIds: [...unitIds] });
  store.getState().updateCampaign({
    currentDate: DAY,
    forces: new Map([[root.id, { ...root, unitIds: [...unitIds] }]]),
    options: {
      ...live().options,
      payForSalaries: false,
      useRoleBasedSalaries: false,
      checkMaintenance: true,
      // Quiet days count a quarter, so this is due every day.
      maintenanceCycleDays: 0.25,
      ...options,
    },
    finances: { transactions: [], balance: new Money(1_000_000) },
    ...updates,
  });
}

const advance = async (days: number): Promise<void> => {
  for (let i = 0; i < days; i++) await campaignStore().getState().advanceDay();
};
const units = (count: number) =>
  Array.from({ length: count }, (_, i) => `unit-${i + 1}`);
const pilots = (
  ...entries: Pick<
    ICampaignRosterEntry,
    'status' | 'primaryRole' | 'experienceLevel'
  >[]
) =>
  createMaintenanceProcessor({
    roster: {
      getState: () => ({
        pilots: entries as ICampaignRosterEntry[],
        applyPilotPatches: () => undefined,
      }),
    },
  });

describe('regular maintenance', () => {
  beforeEach(() => resetCampaignStore());

  it('checks a unit when its cycle is full and reports a changed quality', async () => {
    seed({ maintenanceCycleDays: 1 });
    await advance(3);
    expect(live().unitMaintenance?.['unit-1']).toMatchObject({
      quality: PartQuality.D,
      cycleDays: 0.75,
    });
    expect(live().unitMaintenance?.['unit-1'].lastCheck).toBeUndefined();
    await advance(1);
    expect(live().unitMaintenance?.['unit-1']).toMatchObject({
      cycleDays: 0,
      lastCheck: { date: '3025-01-05', maintained: true, targetNumber: 6 },
    });
  });

  it('moves quality up and down over the months, and says so', async () => {
    seed({});
    const seen = new Set<string>();
    let changes = 0;
    let quality: string = PartQuality.D;
    for (let i = 0; i < 90; i++) {
      await advance(1);
      const now = live().unitMaintenance!['unit-1'].quality;
      if (now !== quality) changes++;
      expect(
        campaignStore()
          .getState()
          // The log also holds what earlier campaigns of this file reported.
          .activityLog.filter(
            ({ campaignId, message }) =>
              campaignId === live().id &&
              /^Maintenance (raised|lowered) the quality of unit-1/.test(
                message,
              ),
          ),
      ).toHaveLength(changes);
      quality = now;
      seen.add(now);
    }
    expect(changes).toBeGreaterThan(1);
    expect(seen.size).toBeGreaterThan(1);
  });

  it('does nothing in a campaign saved before the option existed', async () => {
    seed({ checkMaintenance: undefined });
    await advance(2);
    expect(live().unitMaintenance).toBeUndefined();
  });

  it('counts a repeated day once', () => {
    seed({});
    const step = pilots();
    const once = step.process(live(), DAY).campaign;
    const twice = step.process(once, DAY);
    expect(twice.campaign.unitMaintenance).toEqual(once.unitMaintenance);
    expect(twice.events).toEqual([]);
  });

  it('charges no more than the daily maintenance', async () => {
    seed({});
    await advance(1);
    expect(
      live().finances.transactions.filter(
        ({ type }) => type === TransactionType.Maintenance,
      ),
    ).toHaveLength(1);
    expect(live().finances.balance.amount).toBe(999_900);
  });

  it('is harder while the campaign owes money', () => {
    seed({}, ['unit-1'], {
      finances: { transactions: [], balance: new Money(-1) },
    });
    const { campaign } = pilots().process(live(), DAY);
    expect(campaign.unitMaintenance?.['unit-1'].lastCheck?.targetNumber).toBe(
      7,
    );
  });

  it('leaves out destroyed units', () => {
    seed({}, ['unit-1', 'unit-2'], {
      unitCombatStates: {
        'unit-2': {
          unitId: 'unit-2',
          currentArmorPerLocation: {},
          currentStructurePerLocation: { center_torso: 0 },
          destroyedLocations: ['center_torso'],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          combatReady: false,
          lastCombatOutcomeId: null,
          lastUpdated: DAY.toISOString(),
        },
      },
    });
    const { campaign } = pilots().process(live(), DAY);
    expect(Object.keys(campaign.unitMaintenance!)).toEqual(['unit-1']);
  });

  it('warns about units nobody had time for, until a technician is hired', () => {
    seed({}, units(10));
    const alone = pilots().process(live(), DAY);
    const missed = Object.values(alone.campaign.unitMaintenance!).filter(
      ({ lastCheck }) => !lastCheck?.maintained,
    );
    expect(missed.map(({ lastCheck }) => lastCheck?.targetNumber)).toEqual([
      9, 9,
    ]);
    expect(
      alone.events.filter(({ description }) =>
        description.startsWith('No technician had time'),
      ),
    ).toHaveLength(2);

    const hired = pilots(
      {
        status: CampaignPilotStatus.Active,
        primaryRole: CampaignPersonnelRole.MEK_TECH,
      },
      {
        status: CampaignPilotStatus.Wounded,
        primaryRole: CampaignPersonnelRole.TECH,
      },
    ).process(live(), DAY).campaign.unitMaintenance!;
    expect(
      Object.values(hired).every(({ lastCheck }) => lastCheck?.maintained),
    ).toBe(true);
    // Eight hours by the technician; the workshop does the other two.
    expect(
      Object.values(hired).reduce(
        (sum, { lastCheck }) => sum + lastCheck!.shiftHours,
        0,
      ),
    ).toBe(2);
  });

  it('takes its hours from the day of repairs', async () => {
    const ticket: IRepairTicket = {
      ticketId: 'ticket-1',
      unitId: 'unit-1',
      kind: 'armor',
      location: 'CT',
      expectedHours: 20,
      partsRequired: [],
      createdAt: DAY.toISOString(),
      matchId: null,
      source: 'combat',
      status: 'queued',
    };
    seed({}, units(3), { repairQueue: [ticket] } as Partial<ICampaign>);
    await advance(1);
    expect(live().repairQueue?.[0].remainingHours).toBe(15);
  });

  it('uses the skill of the technicians, the best of them first', () => {
    const tech = (experienceLevel?: MarketExperienceLevel) => ({
      status: CampaignPilotStatus.Active,
      primaryRole: CampaignPersonnelRole.MEK_TECH,
      experienceLevel,
    });
    seed({}, units(17));
    const targets = (...hired: ReturnType<typeof tech>[]) => {
      const { unitMaintenance } = pilots(...hired).process(
        live(),
        DAY,
      ).campaign;
      return units(17).map(
        (id) => unitMaintenance![id].lastCheck!.targetNumber,
      );
    };
    const { GREEN, REGULAR, VETERAN, ELITE } = MarketExperienceLevel;
    // Two dice against 9 minus the level, one easier for every check.
    expect(targets(tech(GREEN), tech(ELITE))).toEqual([
      ...Array<number>(8).fill(3),
      ...Array<number>(8).fill(7),
      6,
    ]);
    expect(targets(tech(REGULAR))[0]).toBe(5);
    expect(targets(tech(VETERAN))[0]).toBe(4);
    // Someone hired before staff had levels works as they did.
    expect(targets(tech())[0]).toBe(6);
  });

  it('damages a badly kept unit, and orders the repair', async () => {
    seed({ payForMaintenance: true }, ['unit-1'], {
      finances: { transactions: [], balance: new Money(-1_000_000) },
      unitMaintenance: { 'unit-1': { quality: PartQuality.A, cycleDays: 0 } },
      unitMaxStates: {
        'unit-1': {
          unitId: 'unit-1',
          maxArmorPerLocation: { left_arm: 10 },
          maxStructurePerLocation: { left_arm: 5 },
          maxAmmoPerBin: {},
        },
      },
    });
    let hurt: ICampaign | undefined;
    for (let day = 0; day < 20 && !hurt; day++) {
      await advance(1);
      if (live().unitCombatStates['unit-1']) hurt = live();
    }
    const state = hurt!.unitCombatStates['unit-1'];
    const { damage, roll, targetNumber } =
      hurt!.unitMaintenance!['unit-1'].lastCheck!;
    expect(roll).toBeLessThan(targetNumber - 1);
    const lost =
      10 +
      5 -
      state.currentArmorPerLocation.left_arm -
      state.currentStructurePerLocation.left_arm;
    expect(lost).toBeGreaterThan(0);
    expect(damage).toMatchObject({ location: 'left_arm', points: lost });
    expect(state.combatReady).toBe(true);
    expect(hurt!.repairQueue).toEqual([
      expect.objectContaining({
        unitId: 'unit-1',
        location: 'left_arm',
        kind: damage!.kind,
        pointsToRestore: lost,
        source: 'maintenance',
        matchId: null,
      }),
    ]);
    expect(
      campaignStore()
        .getState()
        .activityLog.some(
          ({ campaignId, message }) =>
            campaignId === live().id && /damaged/.test(message),
        ),
    ).toBe(true);
  });

  it('never destroys a location, and repeats no damage for the same day', () => {
    const limits = {
      unitId: 'unit-1',
      maxArmorPerLocation: {},
      maxStructurePerLocation: { center_torso: 2 },
      maxAmmoPerBin: {},
    };
    seed({}, ['unit-1'], {
      finances: { transactions: [], balance: new Money(-1) },
      unitMaintenance: { 'unit-1': { quality: PartQuality.A, cycleDays: 0 } },
      unitMaxStates: { 'unit-1': limits },
    });
    const step = pilots();
    let campaign = live();
    for (let day = 2; day < 30; day++) {
      const date = new Date(Date.UTC(3025, 0, day));
      campaign = {
        ...step.process(campaign, date).campaign,
        currentDate: date,
      };
      expect(step.process(campaign, date).campaign.repairQueue).toEqual(
        campaign.repairQueue,
      );
    }
    expect(
      campaign.unitCombatStates['unit-1'].currentStructurePerLocation,
    ).toEqual({ center_torso: 1 });
    expect(campaign.repairQueue).toHaveLength(1);
  });

  it('is saved and loaded', () => {
    seed({});
    const { campaign } = pilots().process(live(), DAY);
    const loaded = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(campaign))),
    );
    expect(loaded.unitMaintenance).toEqual(campaign.unitMaintenance);
  });
});
