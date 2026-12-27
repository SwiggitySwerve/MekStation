import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isRosterPilotPaid } from '@/lib/campaign/personnel/statusRules';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  getExperienceLevel,
  calculatePersonSalary,
  calculateTotalMonthlySalary,
  type SalaryOptions,
} from '../salaryService';
import { oldCampaignOptions } from './oldCampaignOptions.test-support';
import { makeRosterEntry, makeVaultPilot } from './rosterFixtures.test-support';

const DEFAULT_SALARY_OPTIONS: SalaryOptions = {
  salaryMultiplier: 1.0,
  payForSecondaryRole: true,
};

describe('getExperienceLevel', () => {
  const entry = makeRosterEntry();

  it.each([
    ['ultra_green', 99],
    ['green', 100],
    ['green', 499],
    ['regular', 500],
    ['regular', 1999],
    ['veteran', 2000],
    ['elite', 4000],
    ['legendary', 8000],
  ])('returns %s for %i XP', (level, xp) => {
    expect(getExperienceLevel(entry, makeVaultPilot(xp))).toBe(level);
  });

  it('returns ultra_green for pilot with no career field', () => {
    // career is optional on IPilot; absence treats as 0 XP
    const pilotNoCareer = makeVaultPilot(0, { career: undefined });
    expect(getExperienceLevel(entry, pilotNoCareer)).toBe('ultra_green');
  });
});

describe('calculatePersonSalary', () => {
  it('calculates doctor at veteran experience = 2400', () => {
    const entry = makeRosterEntry({
      primaryRole: CampaignPersonnelRole.DOCTOR,
    });
    const pilot = makeVaultPilot(2000); // veteran
    const salary = calculatePersonSalary(entry, pilot, DEFAULT_SALARY_OPTIONS);
    expect(salary.amount).toBe(2400); // 2000 × 1.2
  });

  it('calculates aerospace pilot at legendary = 3600', () => {
    const entry = makeRosterEntry({
      primaryRole: CampaignPersonnelRole.AEROSPACE_PILOT,
    });
    const pilot = makeVaultPilot(8000); // legendary
    const salary = calculatePersonSalary(entry, pilot, DEFAULT_SALARY_OPTIONS);
    expect(salary.amount).toBe(3600); // 1800 × 2.0
  });

  it('combines XP multiplier and salary multiplier', () => {
    const entry = makeRosterEntry({ primaryRole: CampaignPersonnelRole.PILOT });
    const pilot = makeVaultPilot(4000); // elite (1.5x)
    const options: SalaryOptions = {
      salaryMultiplier: 2.0,
      payForSecondaryRole: true,
    };
    const salary = calculatePersonSalary(entry, pilot, options);
    // 1500 × 1.5 × 2.0 = 4500
    expect(salary.amount).toBe(4500);
  });

  it('applies the roster rank pay multiplier', () => {
    const entry = makeRosterEntry({
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 31,
    });
    const pilot = makeVaultPilot(500); // regular
    const salary = calculatePersonSalary(entry, pilot, DEFAULT_SALARY_OPTIONS);

    expect(salary.amount).toBe(2100); // 1500 × regular × mercenary rank 31 (1.4)
  });

  it.each([
    ['CLAN', 3300],
    ['MERC', 3000],
    ['no such system', 3000],
    [undefined, 3000],
  ])('pays rank 40 by the rank system %s', (rankSystemCode, expected) => {
    const entry = makeRosterEntry({
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 40,
    });
    const { total } = calculateTotalMonthlySalary(
      [entry],
      new Map([[entry.pilotId, makeVaultPilot(500)]]),
      { ...oldCampaignOptions(), rankSystemCode },
    );
    expect(total.amount).toBe(expected);
  });
});

describe('calculateTotalMonthlySalary', () => {
  /** Vault pilots p1 to p3, each at regular experience. */
  const regularPilots = () =>
    new Map(['p1', 'p2', 'p3'].map((id) => [id, makeVaultPilot(500, { id })]));

  it('excludes KIA personnel from salary', () => {
    const entry1 = makeRosterEntry({
      pilotId: 'p1',
      primaryRole: CampaignPersonnelRole.PILOT,
      status: CampaignPilotStatus.Active,
    });
    const entry2 = makeRosterEntry({
      pilotId: 'p2',
      primaryRole: CampaignPersonnelRole.PILOT,
      status: CampaignPilotStatus.KIA,
    });

    const pilotsMap = new Map([
      ['p1', makeVaultPilot(500, { id: 'p1' })],
      ['p2', makeVaultPilot(500, { id: 'p2' })],
    ]);

    const options = oldCampaignOptions();
    const breakdown = calculateTotalMonthlySalary(
      [entry1, entry2],
      pilotsMap,
      options,
    );

    expect(breakdown.total.amount).toBe(1500); // Only active pilot
    expect(breakdown.personnelCount).toBe(1);
  });

  it('counts Wounded, Critical and MIA as eligible for salary', () => {
    const entries = [
      makeRosterEntry({ pilotId: 'p1', status: CampaignPilotStatus.Wounded }),
      makeRosterEntry({ pilotId: 'p2', status: CampaignPilotStatus.Critical }),
      makeRosterEntry({ pilotId: 'p3', status: CampaignPilotStatus.MIA }),
    ];

    const pilotsMap = regularPilots();

    const options = oldCampaignOptions();
    const breakdown = calculateTotalMonthlySalary(entries, pilotsMap, options);

    expect(breakdown.personnelCount).toBe(3);
    expect(breakdown.total.amount).toBe(4500); // 3 × 1500 PILOT regular
  });

  it('categorizes salaries by role type', () => {
    // Combat: Pilot = 1500
    const entry1 = makeRosterEntry({
      pilotId: 'p1',
      primaryRole: CampaignPersonnelRole.PILOT,
    });
    // Support: Doctor = 2000
    const entry2 = makeRosterEntry({
      pilotId: 'p2',
      primaryRole: CampaignPersonnelRole.DOCTOR,
    });
    // Civilian: DEPENDENT → UNASSIGNED = 400
    const entry3 = makeRosterEntry({
      pilotId: 'p3',
      primaryRole: CampaignPersonnelRole.DEPENDENT,
    });

    const pilotsMap = regularPilots();

    const options = oldCampaignOptions();
    const breakdown = calculateTotalMonthlySalary(
      [entry1, entry2, entry3],
      pilotsMap,
      options,
    );

    expect(breakdown.combatSalaries.amount).toBe(1500);
    expect(breakdown.supportSalaries.amount).toBe(2000);
    expect(breakdown.civilianSalaries.amount).toBe(400);
    expect(breakdown.total.amount).toBe(3900);
  });

  it('provides per-person salary entries', () => {
    const entry1 = makeRosterEntry({
      pilotId: 'p1',
      primaryRole: CampaignPersonnelRole.PILOT,
    });
    const entry2 = makeRosterEntry({
      pilotId: 'p2',
      primaryRole: CampaignPersonnelRole.DOCTOR,
    });

    const pilotsMap = new Map([
      ['p1', makeVaultPilot(500, { id: 'p1' })],
      ['p2', makeVaultPilot(500, { id: 'p2' })],
    ]);

    const options = oldCampaignOptions();
    const breakdown = calculateTotalMonthlySalary(
      [entry1, entry2],
      pilotsMap,
      options,
    );

    expect(breakdown.entries.size).toBe(2);
    expect(breakdown.entries.get('p1')?.amount).toBe(1500);
    expect(breakdown.entries.get('p2')?.amount).toBe(2000);
  });

  /** One regular PILOT's payroll under an old save's options plus `change`. */
  const payrollOfOnePilot = (
    change: Partial<Parameters<typeof calculateTotalMonthlySalary>[2]>,
  ) =>
    calculateTotalMonthlySalary(
      [
        makeRosterEntry({
          pilotId: 'p1',
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
      ],
      new Map([['p1', makeVaultPilot(500, { id: 'p1' })]]),
      { ...oldCampaignOptions(), ...change },
    );

  it('returns zero when payForSalaries is disabled', () => {
    const breakdown = payrollOfOnePilot({ payForSalaries: false });

    expect(breakdown.total.amount).toBe(0);
    expect(breakdown.personnelCount).toBe(0);
  });

  it('applies salary multiplier from options', () => {
    const breakdown = payrollOfOnePilot({ salaryMultiplier: 2.0 });

    expect(breakdown.total.amount).toBe(3000); // 1500 × 1.0 × 2.0
  });

  it('handles mixed experience levels correctly', () => {
    // Pilot at elite = 1500 × 1.5 = 2250
    const entry1 = makeRosterEntry({
      pilotId: 'p1',
      primaryRole: CampaignPersonnelRole.PILOT,
    });
    // Soldier at green = 1000 × 0.8 = 800
    const entry2 = makeRosterEntry({
      pilotId: 'p2',
      primaryRole: CampaignPersonnelRole.SOLDIER,
    });

    const pilotsMap = new Map([
      ['p1', makeVaultPilot(4000, { id: 'p1' })],
      ['p2', makeVaultPilot(100, { id: 'p2' })],
    ]);

    const options = oldCampaignOptions();
    const breakdown = calculateTotalMonthlySalary(
      [entry1, entry2],
      pilotsMap,
      options,
    );

    expect(breakdown.total.amount).toBe(3050); // 2250 + 800
  });

  it('charges NPC entries (no vault record) at ultra_green rate', () => {
    // NPC domain matrix: finance = PROCESS. With no vault record and no
    // campaign XP, an NPC is paid at the ultra_green tier.
    const entry = makeRosterEntry({
      pilotId: 'npc-001',
      primaryRole: CampaignPersonnelRole.PILOT,
    });

    // Empty pilots map — NPC has no vault counterpart
    const pilotsMap = new Map<string, IPilot>();

    const options = oldCampaignOptions();
    const breakdown = calculateTotalMonthlySalary([entry], pilotsMap, options);

    expect(breakdown.personnelCount).toBe(1);
    expect(breakdown.total.amount).toBe(900); // 1500 × 0.6 (ultra_green)
  });
});

describe('departed payroll exclusion', () => {
  it.each(['retired', 'deserted', 'unknown-legacy-reason', ''])(
    'excludes legacy Active departureReason=%s from monthly payroll',
    (departureReason) => {
      const entry = makeRosterEntry({ departureReason });
      expect(isRosterPilotPaid(entry)).toBe(false);
      const breakdown = calculateTotalMonthlySalary(
        [entry],
        new Map(),
        oldCampaignOptions(),
      );
      expect(breakdown.personnelCount).toBe(0);
      expect(breakdown.total.amount).toBe(0);
      expect(breakdown.entries.size).toBe(0);
    },
  );
  it.each([CampaignPilotStatus.Retired, CampaignPilotStatus.Deserted])(
    'excludes terminal status %s without requiring a reason',
    (status) => {
      const breakdown = calculateTotalMonthlySalary(
        [makeRosterEntry({ status })],
        new Map(),
        oldCampaignOptions(),
      );
      expect(breakdown.personnelCount).toBe(0);
      expect(breakdown.total.amount).toBe(0);
    },
  );
});
