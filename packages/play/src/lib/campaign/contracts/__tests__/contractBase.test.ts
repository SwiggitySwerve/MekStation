/**
 * What a new offer's pay is based on: each basis worked out by hand, and a
 * save without the options keeping the pay by kind of work.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { serializeCampaign } from '@/lib/campaign/persistence/serializeCampaign';
import { loadStarMap } from '@/lib/starmap/starMap';
import {
  type ICampaign,
  createCampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { ForceRole } from '@/types/campaign/enums/ForceRole';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

import { soloContracts } from '../../battle/soloOffers';
import {
  calculateAtBBasePayment,
  generateAtBContracts,
} from '../../contractMarket';
import { getContractPayMultiplier } from '../../markets/marketStandingIntegration';
import { createContractMarketProcessor } from '../../processors/marketProcessors';
import { monthlyContractBase, type IContractCrew } from '../contractBase';

type Unit = readonly [id: string, group: string, cBills?: number];

const COMPANY: readonly Unit[] = [
  ['mech', 'mech/medium', 1_000_000],
  ['tank', 'vehicle', 400_000],
  ['foot', 'infantry', 200_000],
  ['boat', 'dropShip/spheroid/small', 10_000_000],
  ['pod', 'smallCraft', 2_000_000],
  ['jump', 'jumpShip/large', 50_000_000],
  ['station', 'spaceStation/small', 8_000_000],
  ['war', 'warShip/small', 100_000_000],
  ['unpriced', 'mech/light'],
];

const force = (
  id: string,
  forceType: ForceRole,
  unitIds: string[],
  subForceIds: string[] = [],
) => ({ id, forceType, unitIds, subForceIds });

/** The priced units fight; one more sits in a support formation. */
function campaign(
  options: Partial<ICampaignOptions>,
  units: readonly Unit[] = COMPANY,
): ICampaign {
  const all: readonly Unit[] = [...units, ['truck', 'vehicle', 5_000_000]];
  return {
    options: { ...createDefaultCampaignOptions(), ...options },
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    factionStandings: {},
    currentSystemId: 'galatea',
    factionId: 'MERC',
    rootForceId: 'root',
    forces: new Map([
      [
        'root',
        force(
          'root',
          ForceRole.STANDARD,
          units.map(([id]) => id),
          ['s'],
        ),
      ],
      ['s', force('s', ForceRole.SUPPORT, ['truck'])],
    ]),
    missions: new Map(),
    unitCombatStates: {},
    unitMaintenance: Object.fromEntries(
      all.map(([id]) => [id, { quality: PartQuality.D }]),
    ),
    unitMaxStates: Object.fromEntries(
      all.map(([id, priceGroup, cBills]) => [
        id,
        { unitId: id, ...(cBills && { newPrice: { cBills, priceGroup } }) },
      ]),
    ),
  } as unknown as ICampaign;
}

const equipment = (options: Partial<ICampaignOptions> = {}) =>
  monthlyContractBase(campaign({ contractPayBasis: 'equipment', ...options }));

const person = (pilotId: string, primaryRole: CampaignPersonnelRole) => ({
  pilotId,
  pilotName: pilotId,
  primaryRole,
  status: 'active',
  rankIndex: 0,
  xp: 0,
});

const CREW = {
  entries: [
    person('pilot', CampaignPersonnelRole.PILOT),
    person('rifle', CampaignPersonnelRole.SOLDIER),
    person('tech', CampaignPersonnelRole.TECH),
    { ...person('held', CampaignPersonnelRole.PILOT), isBondsman: true },
    { ...person('dead', CampaignPersonnelRole.PILOT), status: 'kia' },
  ],
  pilots: new Map(),
} as unknown as IContractCrew;

// A flat 50 C-bills a day, 1,500 a month, for everyone who is paid.
const payroll = (options: Partial<ICampaignOptions> = {}) =>
  monthlyContractBase(
    campaign({
      contractPayBasis: 'payroll',
      useRoleBasedSalaries: false,
      salaryMultiplier: 1,
      payForSalaries: false,
      ...options,
    }),
    CREW,
  );

describe('the monthly base', () => {
  it('takes each group at its share of the combat units prices', () => {
    // 5%: mech 50,000, tank 20,000, foot 10,000, small craft 100,000;
    // DropShip 1%: 100,000. JumpShip, station and WarShip 0%.
    expect(equipment()).toBe(280_000);
    expect(equipment({ contractEquipmentPercent: 10 })).toBe(460_000);
    expect(equipment({ contractDropShipPercent: 2 })).toBe(380_000);
    // No DropShips, so no small craft either.
    expect(equipment({ contractDropShipPercent: 0 })).toBe(80_000);
    expect(equipment({ contractJumpShipPercent: 1 })).toBe(860_000);
    expect(equipment({ contractWarShipPercent: 1 })).toBe(1_280_000);
  });

  it('counts selling prices and leaves infantry out when asked', () => {
    expect(
      equipment({ contractPayBySaleValue: true, usedPriceQualityD: 0.5 }),
    ).toBe(140_000);
    expect(equipment({ contractPayWithoutInfantry: true })).toBe(270_000);
  });

  it('pays less for each unit past 72, the cheapest last', () => {
    const many = (count: number, contractPayDiminishing: boolean) =>
      monthlyContractBase(
        campaign(
          { contractPayBasis: 'equipment', contractPayDiminishing },
          Array.from(
            { length: count },
            (_, i) => [`m${i}`, 'mech', 1_000_000] as const,
          ),
        ),
      )!;
    expect(many(74, false)).toBe(3_700_000);
    expect(many(74, true)).toBeCloseTo(
      3_600_000 + 50_000 / 1.1233 ** 2 + 50_000 / 1.2466 ** 2,
      4,
    );
    // Never less than a tenth.
    expect(many(101, true) - many(100, true)).toBeCloseTo(5_000, 4);
  });

  it('is the month of salaries under payroll', () => {
    expect(payroll()).toBe(4_500);
    expect(payroll({ contractPayWithoutInfantry: true })).toBe(3_000);
  });

  it('adds three quarters of the running costs when they are paid', () => {
    const from = campaign(
      {
        peacetimeCosts: true,
        useRoleBasedSalaries: false,
        salaryMultiplier: 1,
        payForSalaries: true,
      },
      [['mech', 'mech/medium', 1_000_000]],
    );
    const running = { spareParts: 1_000, ammunition: 600, fuel: 400 };
    const mech = from.unitMaxStates!.mech;
    const costed = {
      ...from,
      unitMaxStates: {
        ...from.unitMaxStates,
        mech: {
          ...mech,
          newPrice: { ...mech.newPrice!, upkeep: { runningCosts: running } },
        },
      },
    } as unknown as ICampaign;
    const crew = {
      ...CREW,
      entries: CREW.entries.map((entry) =>
        entry.pilotId === 'pilot'
          ? { ...entry, assignedUnitId: 'mech' }
          : entry,
      ),
    };
    // 0.75 x (2,000 + the assigned pilot's 1,500) + 5% of 1,000,000.
    for (const contractPayBasis of ['equipment', 'payroll'] as const)
      expect(
        monthlyContractBase(
          { ...costed, options: { ...costed.options, contractPayBasis } },
          crew,
        ),
      ).toBe(52_625);
    const unpaid = {
      ...costed.options,
      contractPayBasis: 'payroll' as const,
      payForSalaries: false,
    };
    expect(monthlyContractBase({ ...costed, options: unpaid }, crew)).toBe(
      51_500,
    );
  });

  it('is none under the old rule or without knowing the people', () => {
    expect(equipment({ contractPayBasis: undefined })).toBeUndefined();
    expect(equipment({ contractPayBasis: 'work' })).toBeUndefined();
    expect(
      monthlyContractBase(campaign({ contractPayBasis: 'payroll' })),
    ).toBeUndefined();
  });

  it('is 0 for a force worth nothing', () => {
    expect(
      monthlyContractBase(campaign({ contractPayBasis: 'payroll' }), {
        entries: [],
        pilots: new Map(),
      }),
    ).toBe(0);
    expect(
      monthlyContractBase(
        campaign({ contractPayBasis: 'equipment' }, [['x', 'mech']]),
      ),
    ).toBe(0);
  });
});

describe('market offers', () => {
  beforeAll(loadStarMap);

  const offer = (from: ICampaign, crew?: IContractCrew) =>
    generateAtBContracts(
      from,
      1,
      0,
      0,
      () => 0.5,
      () => 'c-1',
      crew,
    )[0];
  const days = (from: ReturnType<typeof offer>) =>
    (Date.parse(from.endDate!) - Date.parse(from.startDate!)) / 86_400_000;

  it('pays the base for each month, then the pay multiplier once', () => {
    const made = offer(campaign({ contractPayBasis: 'equipment' }));
    expect(made.terms!.fullPay).toBe(280_000 * (days(made) / 30));
    const doubled = offer(
      campaign({
        contractPayBasis: 'equipment',
        contractBasePayMultiplier: 2,
      }),
    );
    expect(doubled.terms!.fullPay).toBe(made.terms!.fullPay * 2);
  });

  it('pays payroll from the people given to the market', () => {
    const made = offer(
      campaign({
        contractPayBasis: 'payroll',
        useRoleBasedSalaries: false,
        salaryMultiplier: 1,
      }),
      CREW,
    );
    expect(made.terms!.fullPay).toBe(4_500 * (days(made) / 30));
  });

  it('keeps the pay of an older save and pays a worthless force 0', () => {
    const old = campaign({});
    const options = { ...old.options } as Record<string, unknown>;
    for (const key of Object.keys(options))
      if (/^(contractPay|contract\w+Percent|standingChanges)/.test(key))
        delete options[key];
    const before = offer({
      ...old,
      options: options as unknown as ICampaignOptions,
    });
    expect(before.terms!.fullPay).toBe(
      calculateAtBBasePayment(before.atbContractType!, days(before)).amount,
    );
    expect(offer(old)).toEqual({
      ...before,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(
      offer(campaign({ contractPayBasis: 'equipment' }, [['x', 'mech']])).terms!
        .fullPay,
    ).toBe(0);
  });
});

describe('standing and contract pay', () => {
  const liked = (standingChangesContractPay?: boolean) =>
    getContractPayMultiplier(
      {
        options: {
          trackFactionStanding: true,
          standingChangesContractPay,
        },
        factionStandings: { davion: { regard: 45 } },
      } as unknown as ICampaign,
      'davion',
    );

  it('raises pay unless the campaign turned that off', () => {
    expect(liked()).toBeGreaterThan(1);
    expect(liked(true)).toBe(liked());
    expect(liked(false)).toBe(1);
  });
});

describe('offers made away from the market page', () => {
  beforeAll(loadStarMap);

  const paid = createCampaign('Crew', 'MERC', {
    contractPayBasis: 'payroll',
    useRoleBasedSalaries: false,
    salaryMultiplier: 1,
    contractMarketMethod: 'atb_monthly',
  });
  const wholePay = (
    offers: readonly {
      terms?: { fullPay: number };
      startDate?: string;
      endDate?: string;
    }[],
  ) =>
    offers.map(({ terms, startDate, endDate }) => [
      terms!.fullPay,
      (4_500 * (Date.parse(endDate!) - Date.parse(startDate!))) /
        (30 * 86_400_000),
    ]);

  const desk = (from: ICampaign) => ({
    ...serializeCampaign(from),
    rosterProjection: {
      campaignId: from.id,
      units: [],
      pilots: CREW.entries.map((entry) =>
        serializeRosterEntry({ ...entry, hireDate: new Date(0) }),
      ),
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
  });

  it('pays the saved roster on the server', () => {
    const offers = soloContracts(desk(paid), new Map());
    for (const [pay, months] of wholePay(offers)) expect(pay).toBe(months);
  });

  it('pays a Solo offer by what the vault says of a pilot', () => {
    const byRole = desk({
      ...paid,
      options: { ...paid.options, useRoleBasedSalaries: true },
    });
    const ace = { id: 'pilot', skills: { gunnery: 1, piloting: 2 } };
    const pay = (vault: IContractCrew['pilots']) =>
      soloContracts(byRole, vault)[0].terms!.fullPay;
    expect(pay(new Map([['pilot', ace as IPilot]]))).toBeGreaterThan(
      pay(new Map()),
    );
  });

  it('pays the live roster on the monthly refresh', () => {
    const port = <T>(pilots: T) => ({ getState: () => ({ pilots }) });
    const processor = createContractMarketProcessor({
      roster: port(CREW.entries),
      vault: port([]),
    } as never);
    const first = new Date('3025-02-01T00:00:00.000Z');
    const { campaign: after } = processor.process(
      { ...paid, currentDate: first },
      first,
    );
    const { offers } = (after as ICampaignWithCommand).contractMarket!;
    expect(offers.length).toBeGreaterThan(0);
    for (const [pay, months] of wholePay(offers)) expect(pay).toBe(months);
  });
});
