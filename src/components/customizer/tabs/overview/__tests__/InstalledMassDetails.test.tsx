import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IMechInstalledMass } from '@/utils/construction/mechEquipmentWeightTerms';

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';

import type { OverviewBuildSummaryData } from '../useOverviewBuildSummary';

import { BuildSummaryCard } from '../BuildSummaryCard';
import { InstalledMassDetails } from '../InstalledMassDetails';

function makeSummaryData(
  overrides: {
    readonly installedMass?: IMechInstalledMass;
    readonly weightUsed?: number;
    readonly tonnage?: number;
    readonly weightRemaining?: number;
    readonly equipmentWeight?: number;
    readonly jumpJetWeight?: number;
    readonly retainedEquipmentWeight?: number;
  } = {},
): OverviewBuildSummaryData {
  const tonnage = overrides.tonnage ?? 75;
  const weightUsed = overrides.weightUsed ?? 74.25;
  const weightRemaining = overrides.weightRemaining ?? tonnage - weightUsed;
  const jumpJetWeight = overrides.jumpJetWeight ?? 3;
  const retainedEquipmentWeight = overrides.retainedEquipmentWeight ?? 1.5;
  const equipmentWeight = overrides.equipmentWeight ?? 16.25;

  return {
    stats: {
      name: 'Timber Wolf Prime',
      tonnage,
      techBaseMode: TechBaseMode.CLAN,
      engineRating: 375,
      walkMP: 5,
      runMP: 8,
      jumpMP: 3,
      weightUsed,
      weightRemaining,
      armorPoints: 230,
      maxArmorPoints: 231,
      criticalSlotsUsed: 54,
      criticalSlotsTotal: 78,
      heatGenerated: 24,
      heatDissipation: 30,
      validationStatus: 'valid',
      errorCount: 0,
      warningCount: 0,
    },
    calculations: {
      structureWeight: 3.75,
      engineWeight: 19.5,
      gyroWeight: 4,
      cockpitWeight: 3,
      heatSinkWeight: 5,
      jumpJetWeight,
      conversionWeight: 0,
      retainedEquipmentWeight,
      armorWeight: 12,
      totalStructuralWeight: 51.75,
      engineSlots: 10,
      gyroSlots: 4,
      structureSlots: 7,
      cockpitSlots: 6,
      heatSinkSlots: 10,
      armorSlots: 7,
      jumpJetSlots: 3,
      totalSystemSlots: 44,
      integralHeatSinks: 15,
      externalHeatSinks: 0,
      freeHeatSinks: 10,
      heatSinksRequiringWeight: 5,
      totalHeatDissipation: 30,
      walkMP: 5,
      runMP: 8,
      jumpMP: 3,
      installedMass: overrides.installedMass,
    },
    equipmentWeight,
    equipmentCount: 9,
    unplacedInstanceIds: [],
    unplacedItemNames: [],
    validation: {
      isValid: true,
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      status: 'valid',
      hasCriticalErrors: false,
      result: null,
      isLoading: false,
      isValidating: false,
    },
  };
}

const SAMPLE_INSTALLED_MASS: IMechInstalledMass = {
  exact: 74.25,
  verifierRounded: 74.5,
  payload: 16.25,
  mounted: 20.75,
  terms: {
    getWeightMiscEquip: 4.5,
    getWeightWeapon: 12.75,
    getWeightAmmo: 2,
    getWeightPowerAmp: 0,
    getWeightCarryingSpace: 0,
    getArmoredComponentWeight: 1.5,
  },
};

describe('InstalledMassDetails in BuildSummaryCard', () => {
  it('renders an accessible collapsed disclosure below the tonnage bar with all six terms, mounted total, scope note, and separate verifier total', () => {
    render(
      <BuildSummaryCard
        data={makeSummaryData({
          installedMass: SAMPLE_INSTALLED_MASS,
          tonnage: 75,
          weightUsed: 74.25,
          weightRemaining: 0.75,
        })}
      />,
    );

    const breakdownBar = screen.getByTestId('overview-tonnage-breakdown');
    const details = screen.getByTestId(
      'overview-installed-mass-details',
    ) as HTMLDetailsElement;
    expect(
      breakdownBar.compareDocumentPosition(details) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(details.tagName).toBe('DETAILS');
    expect(details.open).toBe(false);

    const summary = details.querySelector('summary');
    expect(summary).not.toBeNull();
    expect(summary).toHaveTextContent('Installed Mass Breakdown');
    expect(summary).toHaveClass('pointer-coarse:min-h-11');

    // Toggle disclosure open and closed via native summary control.
    fireEvent.click(summary!);
    expect(details.open).toBe(true);
    fireEvent.click(summary!);
    expect(details.open).toBe(false);
    fireEvent.click(summary!);
    expect(details.open).toBe(true);

    // Scope note explains Jump Jets and retained systems are already counted
    // in the bar above and are not added again.
    expect(
      within(details).getByText(
        /tonnage bar already includes jump jets and retained systems/i,
      ),
    ).toBeInTheDocument();

    // All six existing named terms render with distinct values and explicit zeros.
    const termRows: ReadonlyArray<readonly [string, string, string]> = [
      ['weapon', 'Weapons', '12.75 t'],
      ['ammo', 'Ammunition', '2.0 t'],
      ['misc-equip', 'Misc Equipment', '4.5 t'],
      ['power-amp', 'Power Amplifiers', '0.0 t'],
      ['carrying-space', 'Carrying Space', '0.0 t'],
      ['armored-components', 'Armored Components', '1.5 t'],
    ];
    for (const [id, label, expectedValue] of termRows) {
      const row = screen.getByTestId(`overview-installed-mass-term-${id}`);
      expect(within(row).getByText(label)).toBeInTheDocument();
      expect(within(row).getByText(expectedValue)).toBeInTheDocument();
    }

    // Mounted total (for the six categories).
    const mountedRow = screen.getByTestId('overview-installed-mass-mounted');
    expect(within(mountedRow).getByText('Mounted Total')).toBeInTheDocument();
    expect(within(mountedRow).getByText('20.75 t')).toBeInTheDocument();

    // MegaMek verifier rounded total is clearly separated from local mass & balance.
    const verifierBlock = screen.getByTestId(
      'overview-installed-mass-verifier',
    );
    expect(
      within(verifierBlock).getByText('MegaMek Verifier Total'),
    ).toBeInTheDocument();
    expect(within(verifierBlock).getByText('74.5 t')).toBeInTheDocument();
    expect(
      within(verifierBlock).getByText(
        /rounds the entire design.*remaining tonnage/i,
      ),
    ).toBeInTheDocument();

    // Local mass readout and bar balance remain owned by local stats/capacity.
    expect(screen.getByText('74.25')).toBeInTheDocument();
    expect(within(breakdownBar).getByText('Free')).toBeInTheDocument();
    expect(within(breakdownBar).getByText('0.75 t')).toBeInTheDocument();
  });

  it('displays contract values directly without recalculating mounted or verifier totals in UI', () => {
    render(
      <BuildSummaryCard
        data={makeSummaryData({
          tonnage: 100,
          weightUsed: 87.25,
          weightRemaining: 12.75,
          equipmentWeight: 10,
          installedMass: {
            exact: 88.1,
            verifierRounded: 88.5,
            payload: 10,
            mounted: 99.5,
            terms: {
              getWeightMiscEquip: 1,
              getWeightWeapon: 2,
              getWeightAmmo: 3,
              getWeightPowerAmp: 0.5,
              getWeightCarryingSpace: 0,
              getArmoredComponentWeight: 1.5,
            },
          },
        })}
      />,
    );

    const mountedRow = screen.getByTestId('overview-installed-mass-mounted');
    expect(within(mountedRow).getByText('99.5 t')).toBeInTheDocument();

    const verifierBlock = screen.getByTestId(
      'overview-installed-mass-verifier',
    );
    expect(within(verifierBlock).getByText('88.5 t')).toBeInTheDocument();
  });

  it('hides the disclosure completely without fallback when installedMass is absent', () => {
    render(
      <BuildSummaryCard
        data={makeSummaryData({
          installedMass: undefined,
          equipmentWeight: 25,
          jumpJetWeight: 4,
          retainedEquipmentWeight: 2,
          weightUsed: 68,
        })}
      />,
    );

    expect(
      screen.queryByTestId('overview-installed-mass-details'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Installed Mass Breakdown'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/MegaMek Verifier Total/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Armored Components')).not.toBeInTheDocument();
    expect(screen.queryByText('Carrying Space')).not.toBeInTheDocument();
    expect(screen.queryByText('Power Amplifiers')).not.toBeInTheDocument();

    const { container } = render(
      <InstalledMassDetails installedMass={undefined} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders invalid or non-finite values as dashes and never fabricates 0.0 t', () => {
    render(
      <InstalledMassDetails
        installedMass={{
          exact: Number.NaN,
          verifierRounded: Number.POSITIVE_INFINITY,
          payload: Number.NaN,
          mounted: Number.NaN,
          terms: {
            getWeightMiscEquip: Number.NEGATIVE_INFINITY,
            getWeightWeapon: 5,
            getWeightAmmo: Number.NaN,
            getWeightPowerAmp: -1,
            getWeightCarryingSpace: 0,
            getArmoredComponentWeight: Number.POSITIVE_INFINITY,
          },
        }}
      />,
    );

    expect(
      within(
        screen.getByTestId('overview-installed-mass-term-weapon'),
      ).getByText('5.0 t'),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByTestId('overview-installed-mass-term-carrying-space'),
      ).getByText('0.0 t'),
    ).toBeInTheDocument();

    const invalidTestIds = [
      'overview-installed-mass-term-misc-equip',
      'overview-installed-mass-term-ammo',
      'overview-installed-mass-term-power-amp',
      'overview-installed-mass-term-armored-components',
      'overview-installed-mass-mounted',
      'overview-installed-mass-verifier',
    ];
    for (const testId of invalidTestIds) {
      const container = screen.getByTestId(testId);
      expect(within(container).getByText('—')).toBeInTheDocument();
      expect(within(container).queryByText('0.0 t')).not.toBeInTheDocument();
    }
  });
});
