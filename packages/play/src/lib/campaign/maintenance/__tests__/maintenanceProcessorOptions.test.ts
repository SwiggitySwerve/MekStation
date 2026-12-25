/** The day's maintenance step under the campaign's maintenance options. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

import type { IDayEvent } from '../../dayPipeline';

import { createMaintenanceProcessor } from '../maintenanceProcessor';

const DATE = new Date('3025-01-01T00:00:00.000Z');

/** Twenty armored places, so a failed check has plenty to break. */
const armor = Object.fromEntries(
  Array.from({ length: 20 }, (_, index) => [`place${index}`, 5]),
);

/** The unit's maintenance record after one day of one unit of this group. */
function day(
  options: Partial<ICampaign['options']>,
  priceGroup = 'vehicle',
  quality?: PartQuality,
) {
  const base = createCampaign('Test', 'davion', {}, CampaignType.MERCENARY);
  const root = {
    id: base.rootForceId,
    unitIds: ['unit'],
    subForceIds: [],
  } as unknown as IForce;
  const limits: IUnitMaxState = {
    unitId: 'unit',
    maxArmorPerLocation: armor,
    maxStructurePerLocation: {},
    maxAmmoPerBin: {},
    newPrice: { cBills: 1000, priceGroup },
  };
  const campaign: ICampaign = {
    ...base,
    currentDate: DATE,
    forces: new Map([[root.id, root]]),
    unitMaxStates: { unit: limits },
    ...(quality
      ? { unitMaintenance: { unit: { quality, cycleDays: 0 } } }
      : {}),
    options: {
      ...base.options,
      checkMaintenance: true,
      // A quiet day moves the cycle a quarter, so each day checks.
      maintenanceCycleDays: 0.25,
      ...options,
    },
  };
  const result = createMaintenanceProcessor({
    roster: {
      getState: () => ({
        pilots: [],
        units: [
          {
            unitId: 'unit',
            unitName: 'Atlas AS7-D',
            chassisVariant: 'AS7-D',
            readiness: 'Ready',
          },
        ],
        applyPilotPatches: () => undefined,
      }),
    },
  }).process(campaign, DATE);
  const done = result as { campaign: ICampaign; events: IDayEvent[] };
  return {
    record: done.campaign.unitMaintenance?.unit,
    lines: done.events.map((event) => event.description),
  };
}

const checked = (options: Partial<ICampaign['options']>, priceGroup?: string) =>
  day(options, priceGroup).record;

describe('maintenance step options', () => {
  it('does not check infantry nobody has to maintain', () => {
    const off = { techniciansMaintainInfantry: false };
    expect(checked(off, 'infantry')).toBeUndefined();
    expect(checked(off, 'battleArmor')?.lastCheck).toBeDefined();
    expect(
      checked({ techniciansMaintainInfantry: undefined }, 'infantry')
        ?.lastCheck,
    ).toBeDefined();
  });

  it("checks against the campaign's number", () => {
    const older = checked({ maintenanceCheckModifier: undefined });
    expect(older?.lastCheck?.targetNumber).toBe(6);
    expect(
      checked({ maintenanceCheckModifier: 3 })?.lastCheck?.targetNumber,
    ).toBe(10);
  });

  it('damages less under the gentle rule', () => {
    const hard = { maintenanceCheckModifier: 10 };
    expect(
      checked({ ...hard, gentleMaintenanceDamage: undefined })?.lastCheck
        ?.damage,
    ).toHaveLength(20);
    expect(
      checked({ ...hard, gentleMaintenanceDamage: true })?.lastCheck?.damage,
    ).toBeUndefined();
  });

  it('logs every due check with what made up its number', () => {
    // The best quality cannot rise, so only the log tells of this check.
    const quiet = { maintenanceCheckModifier: -20 };
    const run = (logMaintenance?: boolean) =>
      day({ ...quiet, logMaintenance }, 'vehicle', PartQuality.F);
    const on = run(true);
    expect(on.record?.quality).toBe('F');
    expect(on.lines).toEqual([
      `Maintenance check of Atlas AS7-D: rolled ${on.record?.lastCheck?.roll}, needed -15 (Workshop skill +7, Campaign maintenance modifier -20, Quality F -2). Passed; quality stays F.`,
    ]);
    expect(run(undefined).lines).toEqual([]);
    expect(run(false).lines).toEqual([]);
  });

  it('turns the letters in the report and keeps the saved quality', () => {
    const quiet = { maintenanceCheckModifier: -20 };
    const turned = day({ ...quiet, qualityNamesReversed: true });
    expect(turned.record?.quality).toBe('E');
    expect(turned.lines).toEqual([
      'Maintenance raised the quality of unit from C to B.',
    ]);
    expect(
      day({ ...quiet, qualityNamesReversed: true, logMaintenance: true })
        .lines[0],
    ).toContain('quality rose from C to B.');
  });
});

describe('maintenance time', () => {
  it('takes that many hours and lowers the number by one for each step', () => {
    const usual = checked({ defaultMaintenanceTime: undefined })?.lastCheck;
    const longer = checked({ defaultMaintenanceTime: 4 })?.lastCheck;
    expect([usual?.shiftHours, usual?.targetNumber]).toEqual([1, 6]);
    expect([longer?.shiftHours, longer?.targetNumber]).toEqual([4, 3]);
    // Nobody can give it nine of the workshop's eight hours.
    const never = checked({ defaultMaintenanceTime: 9 })?.lastCheck;
    expect([never?.maintained, never?.targetNumber]).toEqual([false, 9]);
  });
});

describe('era modifiers', () => {
  const target = (options: Partial<ICampaign['options']>) =>
    checked(options)?.lastCheck?.targetNumber;

  it('change nothing while the option is off or absent', () => {
    expect(target({ useEraMods: false })).toBe(target({}));
    expect(target({ useEraMods: undefined })).toBe(target({}));
  });

  it("add the faction's number for the era to a check, by name", () => {
    // A mercenary in 3025 adds 2.
    expect(target({ useEraMods: true })).toBe((target({}) as number) + 2);
    const log = { useEraMods: true, logMaintenance: true };
    expect(day(log).lines.join()).toContain('Era +2');
  });
});
