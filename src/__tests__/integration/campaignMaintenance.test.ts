/**
 * Regular maintenance through the live campaign store and its real day step:
 * quality moves, a repeated day counts once, and checks take repair time.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { battleCondition } from '@/lib/campaign/battle/battleCondition';
import { breakParts } from '@/lib/campaign/maintenance/maintenanceDamage';
import { createMaintenanceProcessor } from '@/lib/campaign/maintenance/maintenanceProcessor';
import {
  reconcileAssignedUnitMaxStates,
  sameMaxima,
  unitMaxStateFromAdapted,
} from '@/lib/campaign/maxState/unitMaxStateResolver';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { completeRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { isBeyondRepair } from '@/lib/finances/beyondRepair';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { maintenanceDamagesOf } from '@/types/campaign/quality/IUnitQuality';
import { PartQuality } from '@/types/campaign/quality/PartQuality';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { whyUnitStaysHome } from '@/types/campaign/unitStaysHome';
import { campaignConditionSchema } from '@/types/gameplay/CampaignCondition';

import galahad from '../../../public/data/units/battlemechs/1-age-of-war/advanced/Galahad GLH-1D.json';
import demolisher from '../../../public/data/units/vehicles/Demolisher Heavy Tank (Arrow IV).json';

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
    // A random seed leaves a part unbroken now and then.
    rngSeed: 1,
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
        units: [],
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
    const lost = {
      armor: 10 - state.currentArmorPerLocation.left_arm,
      structure: 5 - state.currentStructurePerLocation.left_arm,
    };
    const damages = maintenanceDamagesOf(
      hurt!.unitMaintenance!['unit-1'].lastCheck,
    );
    expect(damages.length).toBeGreaterThan(0);
    for (const { kind, location, points } of damages) {
      expect(location).toBe('left_arm');
      expect(points).toBe(lost[kind as 'armor' | 'structure']);
    }
    expect(state.combatReady).toBe(true);
    expect(hurt!.repairQueue).toEqual(
      damages.map(({ kind, points }) =>
        expect.objectContaining({
          unitId: 'unit-1',
          location: 'left_arm',
          kind,
          pointsToRestore: points,
          source: 'maintenance',
          matchId: null,
        }),
      ),
    );
    expect(
      campaignStore()
        .getState()
        .activityLog.some(
          ({ campaignId, message }) =>
            campaignId === live().id && /damaged/.test(message),
        ),
    ).toBe(true);
  });

  it('never destroys the center torso, and repeats no damage for the same day', () => {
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

  describe('of a real design', () => {
    const design = adaptUnitFromData(galahad as unknown as IFullUnit);
    const limits = unitMaxStateFromAdapted('unit-1', design);

    /** Completes an order with its parts in store. */
    const repairWithSpares = (order: IRepairTicket, state: IUnitCombatState) =>
      completeRepairTicket(
        order,
        order.partsRequired.map(({ partId, quantity }, i) => ({
          inventoryId: `lot-${i}`,
          partId,
          partName: partId,
          quantity,
          source: 'acquisition' as const,
          acquiredAt: DAY.toISOString(),
        })),
        state,
        limits,
        DAY.toISOString(),
      );

    /**
     * Checks a unit on many days with no money, held at one quality: only the
     * worst, A, can destroy a part and so take a limb.
     */
    function neglect(days: number, quality: PartQuality) {
      const unitMaintenance = { 'unit-1': { quality, cycleDays: 0 } };
      seed({}, ['unit-1'], {
        finances: { transactions: [], balance: new Money(-1) },
        unitMaxStates: { 'unit-1': limits },
      });
      const step = pilots();
      const seen = [live()];
      const messages: string[] = [];
      for (let day = 2; day < 2 + days; day++) {
        const date = new Date(Date.UTC(3025, 0, day));
        const { campaign, events } = step.process(
          { ...seen.at(-1)!, unitMaintenance },
          date,
        );
        messages.push(...events.map(({ description }) => description));
        seen.push({ ...campaign, currentDate: date });
      }
      return { seen, messages, last: seen.at(-1)! };
    }

    it('lists each mounted item once, and nothing a check cannot break', () => {
      const names = (limits.mountedParts ?? []).map(
        ({ componentName }) => componentName,
      );
      expect(names.filter((name) => name === 'PPC')).toHaveLength(2);
      expect(names.filter((name) => name === 'Large Laser')).toHaveLength(2);
      // Three slots make one double heat sink; 21 slots of them are mounted.
      expect(names.filter((name) => name === 'ISDoubleHeatSink')).toHaveLength(
        7,
      );
      // Five systems slot by slot, and the actuators but no shoulder or hip.
      const count = (type: string) =>
        (limits.mountedParts ?? []).filter(
          ({ componentType }) => componentType === type,
        ).length;
      expect(
        ['engine', 'gyro', 'sensor', 'life_support', 'cockpit'].map(count),
      ).toEqual([6, 4, 2, 2, 1]);
      // The Galahad has no hand actuators.
      expect(count('actuator')).toBe(10);
      expect(names).toHaveLength(11 + 15 + 10);
    });

    it('is added to limits saved without it when the assigned copy loads', async () => {
      const unit = {
        unitId: 'unit-1',
        unitRef: 'galahad-glh-1d',
        unitSource: 'canonical' as const,
      };
      const reload = (stored: IUnitMaxState) =>
        reconcileAssignedUnitMaxStates(
          [unit],
          { 'unit-1': stored },
          async () => ({
            kind: 'bound',
            unitSource: 'canonical',
            design: galahad as unknown as IFullUnit,
            digest: 'digest-1',
          }),
        );
      const { mountedParts: _, ...older } = {
        ...limits,
        assignedCopy: {
          unitRef: unit.unitRef,
          unitSource: unit.unitSource,
          digest: 'digest-1',
        },
      };
      const filled = (await reload(older)).get('unit-1')!;
      expect(filled.mountedParts).toEqual(limits.mountedParts);
      expect((await reload(filled)).size).toBe(0);
      // Nor is a save from before the items were kept another unit.
      expect(sameMaxima(older, limits)).toBe(true);
      // One saved before the systems were listed takes them too.
      const weapons = filled.mountedParts!.filter(
        ({ componentType }) => componentType === 'weapon',
      );
      expect(
        (await reload({ ...filled, mountedParts: weapons })).get('unit-1')!
          .mountedParts,
      ).toEqual(limits.mountedParts);
    });

    it('damages several parts in one check, and says so in one line', () => {
      const { seen, messages } = neglect(1, PartQuality.A);
      const damages = maintenanceDamagesOf(
        seen[1].unitMaintenance!['unit-1'].lastCheck,
      );
      expect(damages.length).toBeGreaterThan(1);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatch(/A bad maintenance check damaged unit-1: /);
      expect(messages[0]).not.toContain('\n');
    });

    it('breaks weapons the next battle starts without, until repaired', () => {
      const { last } = neglect(40, PartQuality.B);
      const state = last.unitCombatStates['unit-1'];
      const broken = state.destroyedComponents;
      expect(
        broken.some(({ componentType }) => componentType === 'weapon'),
      ).toBe(true);
      // Nothing breaks twice: 11 items, 5 systems and 10 actuators.
      expect(broken).toHaveLength(26);

      // The broken cockpit and engine keep it home; a battle starts with the rest.
      const fight = (from: IUnitCombatState) =>
        battleCondition(design, {
          name: 'Galahad',
          state: from,
          pilotWounds: 0,
        });
      expect(() => fight(state)).toThrow('cannot deploy.');
      expect(isBeyondRepair(state, limits)).toBe(false);
      const condition = fight({
        ...state,
        destroyedComponents: broken.filter(
          ({ componentType }) =>
            componentType !== 'cockpit' && componentType !== 'engine',
        ),
      });
      expect(campaignConditionSchema.parse(condition)).toBeTruthy();
      const hits = condition.criticalHits ?? [];
      const hitWeapons = hits.flatMap(({ weaponId }) => weaponId ?? []);
      expect(new Set(hitWeapons)).toEqual(
        new Set(design.weapons.map(({ id }) => id)),
      );

      const orders = last.repairQueue!.filter(
        ({ kind }) => kind === 'component',
      );
      expect(orders).toHaveLength(broken.length);
      let repaired = state;
      for (const order of orders) {
        expect(order.source).toBe('maintenance');
        const done = repairWithSpares(order, repaired);
        if (done.kind !== 'completed') throw new Error(done.reason);
        repaired = done.state!;
      }
      expect(repaired.destroyedComponents).toEqual([]);
      expect(whyUnitStaysHome(repaired, limits)).toBeUndefined();
    });

    it('gives each system one order, the engine at most three hits', () => {
      for (const quality of [PartQuality.A, PartQuality.B]) {
        const { last } = neglect(60, quality);
        const state = last.unitCombatStates['unit-1'];
        for (const type of [
          'engine',
          'gyro',
          'sensor',
          'life_support',
          'cockpit',
        ]) {
          const entries = state.destroyedComponents.filter(
            ({ componentType }) => componentType === type,
          );
          if (quality === PartQuality.B) expect(entries).toHaveLength(1);
          expect(entries.length).toBeLessThanOrEqual(1);
          if (entries.length === 0) continue;
          expect(
            last.repairQueue!.filter(
              ({ componentName }) => componentName === entries[0].name,
            ),
          ).toHaveLength(1);
          if (type === 'engine') expect(entries[0].hits).toHaveLength(3);
        }
        expect(state.combatReady).toBe(true);
        expect(isBeyondRepair(state, limits)).toBe(false);
      }
    });

    /** A design with engine slots in both side torsos. */
    const withSideEngines = (slots: number): IUnitMaxState => ({
      ...limits,
      mountedParts: [
        ...limits.mountedParts!,
        ...['left_torso', 'right_torso'].flatMap((location) =>
          Array.from({ length: slots }, (_, slotIndex) => ({
            location,
            slotIndex,
            slotCount: 1,
            componentType: 'engine' as const,
            componentName: 'Engine',
          })),
        ),
      ],
    });

    it('takes a side torso whose engine slots keep the unit home', () => {
      const xl = withSideEngines(3);
      const { state } = breakParts(xl, undefined, () => 4, '3025-01-02')!;
      expect(state.destroyedLocations).toContain('left_torso');
      expect(whyUnitStaysHome(state, xl)).toBeDefined();
      expect(isBeyondRepair(state, xl)).toBe(false);
    });

    it('takes side torsos the unit still goes out without, until repaired', () => {
      const light = withSideEngines(1);
      const broken = breakParts(light, undefined, () => 4, '3025-01-02')!;
      const { state } = broken;
      expect([...state.destroyedLocations].sort()).toEqual([
        'head',
        'left_arm',
        'left_leg',
        'left_torso',
        'right_arm',
        'right_leg',
        'right_torso',
      ]);
      const sideOnly: IUnitCombatState = {
        ...state,
        destroyedLocations: ['left_torso', 'right_torso'],
        currentStructurePerLocation: {
          ...light.maxStructurePerLocation,
          left_torso: 0,
          right_torso: 0,
        },
        destroyedComponents: [],
      };
      expect(whyUnitStaysHome(sideOnly, light)).toBeUndefined();
      const condition = battleCondition(design, {
        name: 'Galahad',
        state: sideOnly,
        pilotWounds: 0,
      });
      expect(condition.destroyedLocations).toEqual([
        'left_torso',
        'right_torso',
      ]);
      let repaired = state;
      for (const order of broken.tickets.filter(
        ({ kind }) => kind === 'structure',
      )) {
        const done = repairWithSpares(order, repaired);
        if (done.kind !== 'completed') throw new Error(done.reason);
        repaired = done.state!;
      }
      expect(repaired.destroyedLocations).toEqual([]);
    });

    it('takes a limb or the head, never the center torso, and repairs restore it', () => {
      const { last } = neglect(60, PartQuality.A);
      const state = last.unitCombatStates['unit-1'];
      expect(state.destroyedLocations.length).toBeGreaterThan(0);
      // Without its center torso a 'Mech could never be repaired.
      expect(state.destroyedLocations).not.toContain('center_torso');
      expect(state.currentStructurePerLocation.center_torso).toBe(1);
      expect(state.destroyedLocations).toContain('head');
      expect(state.combatReady).toBe(true);
      let repaired = state;
      for (const order of last.repairQueue!.filter(
        ({ kind }) => kind === 'structure',
      )) {
        const done = repairWithSpares(order, repaired);
        if (done.kind !== 'completed') throw new Error(done.reason);
        repaired = done.state!;
      }
      expect(repaired.destroyedLocations).toEqual([]);
      expect(repaired.currentStructurePerLocation).toEqual(
        limits.maxStructurePerLocation,
      );
    });
  });

  describe('of a combat vehicle', () => {
    const tank = adaptUnitFromData(demolisher as unknown as IFullUnit);
    const limits = unitMaxStateFromAdapted('unit-1', tank);
    const gunIds = tank.weapons.map(({ id }) => id).sort();

    it('breaks each weapon once, takes only the turret, and repairs restore it', () => {
      expect(
        limits.mountedParts?.map(({ weaponId }) => weaponId).sort(),
      ).toEqual(gunIds);
      // A battle records every vehicle hit at slot 0: here on the second of
      // two equal guns in the turret.
      const [, second] = limits.mountedParts!.filter(
        ({ location }) => location === limits.mountedParts![0].location,
      );
      const fought: IUnitCombatState = {
        ...createInitialCombatState({
          unitId: 'unit-1',
          armorPerLocation: limits.maxArmorPerLocation,
          structurePerLocation: limits.maxStructurePerLocation,
          ammoPerBin: limits.maxAmmoPerBin,
        }),
        destroyedComponents: [
          {
            location: second.location,
            slot: 0,
            componentType: 'weapon',
            name: second.componentName,
            destroyedAt: 'match-1',
            hits: [
              {
                location: second.location,
                slotIndex: 0,
                componentType: 'weapon',
                componentName: second.componentName,
                effect: 'weapon_destroyed',
                destroyed: true,
                weaponId: second.weaponId,
              },
            ],
          },
        ],
      };
      seed({}, ['unit-1'], {
        finances: { transactions: [], balance: new Money(-1) },
        unitMaxStates: { 'unit-1': limits },
        unitCombatStates: { 'unit-1': fought },
        repairQueue: buildTicketsFromUnitState({
          state: fought,
          maxState: limits,
          matchId: 'match-1',
          createdAt: DAY.toISOString(),
        }),
      } as Partial<ICampaign>);
      const step = pilots();
      let campaign = live();
      for (let day = 2; day < 62; day++) {
        const date = new Date(Date.UTC(3025, 0, day));
        campaign = {
          ...step.process(
            {
              ...campaign,
              unitMaintenance: {
                'unit-1': { quality: PartQuality.A, cycleDays: 0 },
              },
            },
            date,
          ).campaign,
          currentDate: date,
        };
      }
      const state = campaign.unitCombatStates['unit-1'];
      expect(
        state.destroyedLocations.filter((place) => place !== 'Turret'),
      ).toEqual([]);
      expect(isBeyondRepair(state, limits)).toBe(false);
      const condition = battleCondition(tank, {
        name: 'Demolisher',
        state,
        pilotWounds: 0,
      });
      expect(campaignConditionSchema.parse(condition)).toBeTruthy();
      const hits = (condition.criticalHits ?? []).filter(
        ({ componentType }) => componentType === 'weapon',
      );
      expect(hits.map(({ weaponId }) => weaponId).sort()).toEqual(gunIds);
      expect(new Set(hits.map(({ effect }) => effect))).toEqual(
        new Set(['weapon_destroyed']),
      );
      let repaired = state;
      for (const order of campaign.repairQueue!.filter(
        ({ kind }) => kind === 'component' || kind === 'structure',
      )) {
        const done = completeRepairTicket(
          order,
          order.partsRequired.map(({ partId, quantity }, i) => ({
            inventoryId: `lot-${i}`,
            partId,
            partName: partId,
            quantity,
            source: 'acquisition' as const,
            acquiredAt: DAY.toISOString(),
          })),
          repaired,
          limits,
          DAY.toISOString(),
        );
        if (done.kind !== 'completed') throw new Error(done.reason);
        repaired = done.state!;
      }
      expect(repaired.destroyedComponents).toEqual([]);
      expect(repaired.destroyedLocations).toEqual([]);
    });
  });

  it('saves and loads the mounted items of a design', () => {
    const limits = unitMaxStateFromAdapted(
      'unit-1',
      adaptUnitFromData(galahad as unknown as IFullUnit),
    );
    seed({}, ['unit-1'], { unitMaxStates: { 'unit-1': limits } });
    const loaded = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(live()))),
    );
    expect(limits.mountedParts).toBeDefined();
    expect(loaded.unitMaxStates?.['unit-1'].mountedParts).toEqual(
      limits.mountedParts,
    );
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
