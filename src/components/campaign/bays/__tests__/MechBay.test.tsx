/**
 * Mech Bay — render tests
 *
 * Covers the scenarios "Mech Bay lists every roster
 * unit" and "Mech Bay empty state".
 */

import { render, screen, within } from '@testing-library/react';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import React from 'react';

import type { IUnitMaintenance } from '@/types/campaign/quality/IUnitQuality';
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { resolveMechBayLoadout } from '@/lib/campaign/bays/resolveMechBayUnit';
import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import { buildMechBayUnitLoadoutMaps } from '@/pages/gameplay/campaigns/[id]/mech-bay';
import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

import {
  SAMPLE_REPAIR_BAY,
  SAMPLE_ROSTER_UNITS,
} from '../__fixtures__/bayFixtures';
import { MechBay } from '../MechBay';

function makeTempCatalogWithBVReport(): {
  readonly baseDir: string;
  readonly service: NodeCanonicalUnitService;
} {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-bay-bv-'));
  const catalogDir = path.join(
    baseDir,
    'public',
    'data',
    'units',
    'battlemechs',
  );
  fs.mkdirSync(catalogDir, { recursive: true });
  fs.writeFileSync(
    path.join(catalogDir, 'index.json'),
    JSON.stringify({
      version: 'mech-bay-bv-test',
      generatedAt: '2026-07-08T00:00:00.000Z',
      totalUnits: 2,
      units: [
        {
          id: 'atlas-as7-d',
          chassis: 'Atlas',
          model: 'AS7-D',
          tonnage: 100,
          techBase: 'INNER_SPHERE',
          year: 3025,
          path: 'atlas.json',
        },
        {
          id: 'warhammer-whm-6r',
          chassis: 'Warhammer',
          model: 'WHM-6R',
          tonnage: 70,
          techBase: 'INNER_SPHERE',
          year: 3025,
          path: 'warhammer.json',
        },
      ],
    }),
  );

  const bvReportPath = path.join(baseDir, 'bv-validation-report.json');
  fs.writeFileSync(
    bvReportPath,
    JSON.stringify({
      allResults: [
        {
          unitId: 'atlas-as7-d',
          calculatedBV: 1897,
        },
        {
          unitId: 'warhammer-whm-6r',
          calculatedBV: 1299,
        },
      ],
    }),
  );

  return {
    baseDir,
    service: new NodeCanonicalUnitService(baseDir, { bvReportPath }),
  };
}

describe('MechBay', () => {
  it('renders a row for every roster unit', () => {
    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        campaignId="campaign-1"
      />,
    );
    for (const unit of SAMPLE_ROSTER_UNITS) {
      expect(
        screen.getByTestId(`mech-bay-row-${unit.unitId}`),
      ).toBeInTheDocument();
    }
  });

  it('shows the damage-state readiness for each unit', () => {
    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        campaignId="campaign-1"
      />,
    );
    expect(screen.getByText('Damaged')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Destroyed')).toBeInTheDocument();
  });

  it('shows the repair-ticket count per unit', () => {
    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        campaignId="campaign-1"
      />,
    );
    // unit-atlas has 3 tickets in the fixture, unit-locust has 1.
    expect(
      screen.getByTestId('mech-bay-ticket-count-unit-atlas'),
    ).toHaveTextContent('3 tickets');
    expect(
      screen.getByTestId('mech-bay-ticket-count-unit-locust'),
    ).toHaveTextContent('1 ticket');
    // unit-warhammer has no tickets.
    expect(
      screen.queryByTestId('mech-bay-ticket-count-unit-warhammer'),
    ).not.toBeInTheDocument();
  });

  it('shows quality and the last maintenance check while checks are on', () => {
    const [first, second] = SAMPLE_ROSTER_UNITS;
    const bay = (maintenance?: Record<string, IUnitMaintenance>) => (
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={[]}
        campaignId="c1"
        maintenanceByUnitId={maintenance}
      />
    );
    const { rerender } = render(
      bay({
        [first.unitId]: {
          quality: PartQuality.C,
          cycleDays: 0,
          lastCheck: {
            date: '3025-01-08',
            maintained: false,
            shiftHours: 0,
            roll: 4,
            targetNumber: 9,
            qualityBefore: PartQuality.D,
          },
        },
      }),
    );
    expect(
      screen.getByTestId(`mech-bay-maintenance-${first.unitId}`),
    ).toHaveTextContent(
      'Quality: C (Below Average). Last check 3025-01-08: rolled 4 against 9, was D, no technician had time.',
    );
    expect(
      screen.getByTestId(`mech-bay-maintenance-${second.unitId}`),
    ).toHaveTextContent('Quality: D (Standard). Not checked yet.');
    rerender(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={[]}
        campaignId="c1"
        qualityNamesReversed
        maintenanceByUnitId={{
          [first.unitId]: {
            quality: PartQuality.A,
            cycleDays: 0,
            lastCheck: {
              date: '3025-01-08',
              maintained: true,
              shiftHours: 1,
              roll: 2,
              targetNumber: 9,
              qualityBefore: PartQuality.B,
            },
          },
        }}
      />,
    );
    expect(
      screen.getByTestId(`mech-bay-maintenance-${first.unitId}`),
    ).toHaveTextContent('Quality: F (Worst).');
    expect(
      screen.getByTestId(`mech-bay-maintenance-${first.unitId}`),
    ).toHaveTextContent('was E.');
    rerender(bay());
    expect(screen.queryByText(/Quality:/)).not.toBeInTheDocument();
  });

  it('shows one damage of an older save, and several of one check', () => {
    const [first, second] = SAMPLE_ROSTER_UNITS;
    const kept = (
      damage: NonNullable<IUnitMaintenance['lastCheck']>['damage'],
    ): IUnitMaintenance => ({
      quality: PartQuality.D,
      cycleDays: 0,
      lastCheck: {
        date: '3025-01-08',
        maintained: true,
        shiftHours: 1,
        roll: 2,
        targetNumber: 9,
        qualityBefore: PartQuality.D,
        damage,
      },
    });
    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={[]}
        campaignId="c1"
        maintenanceByUnitId={{
          [first.unitId]: kept({
            kind: 'armor',
            location: 'left_arm',
            points: 2,
          }),
          [second.unitId]: kept([
            { kind: 'armor', location: 'head', points: 1 },
            { kind: 'armor', location: 'left_arm', points: 2 },
            { kind: 'structure', location: 'right_arm', points: 4, lost: true },
            {
              kind: 'component',
              location: 'left_torso',
              points: 1,
              name: 'Medium Laser',
            },
          ]),
        }}
      />,
    );
    expect(
      screen.getByTestId(`mech-bay-maintenance-${first.unitId}`),
    ).toHaveTextContent('no change, 2 armor (Left Arm).');
    expect(
      screen.getByTestId(`mech-bay-maintenance-${second.unitId}`),
    ).toHaveTextContent(
      'no change, 3 armor (Head, Left Arm), Right Arm destroyed, Medium Laser broken (Left Torso).',
    );
  });

  it('provides a Repair Bay drill-down link per row', () => {
    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        campaignId="campaign-1"
      />,
    );
    const link = screen.getByTestId('mech-bay-drilldown-unit-atlas');
    expect(link).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/repair-bay?unit=unit-atlas',
    );
  });

  it('renders a per-unit Refit affordance and fires onLaunchRefit (CP3)', () => {
    const onLaunchRefit = jest.fn();
    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        campaignId="campaign-1"
        onLaunchRefit={onLaunchRefit}
      />,
    );
    screen.getByTestId('mech-bay-refit-unit-atlas').click();
    expect(onLaunchRefit).toHaveBeenCalledWith('unit-atlas');
  });

  it('explains mission eligibility and exposes a blocker fix action', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission: undefined,
      units: SAMPLE_ROSTER_UNITS,
      repairBay: SAMPLE_REPAIR_BAY,
      selectedRosterUnitIds: ['unit-locust'],
      baseCampaignHref: '/gameplay/campaigns/campaign-1',
    });
    const readinessByUnitId = new Map(
      projection.units.map((unit) => [unit.unit.unitId, unit]),
    );
    const unitTonnageById = new Map([['unit-locust', 20]]);

    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        readinessByUnitId={readinessByUnitId}
        unitTonnageById={unitTonnageById}
        repairBay={SAMPLE_REPAIR_BAY}
        campaignId="campaign-1"
      />,
    );

    expect(
      screen.getByTestId('mech-bay-readiness-status-unit-locust'),
    ).toHaveTextContent('blocked');
    expect(screen.getByTestId('mech-bay-pilot-unit-locust')).toHaveTextContent(
      'Unassigned',
    );
    expect(
      screen.getByTestId('mech-bay-eligibility-unit-locust'),
    ).toHaveTextContent('Unit is destroyed and cannot deploy.');
    expect(
      screen.getByTestId('mech-bay-loadout-unit-locust'),
    ).toHaveTextContent('Weight: 20 tons');
    expect(
      screen.getByTestId('mech-bay-loadout-unit-locust'),
    ).toHaveTextContent('Supply: 1 ammo ticket');
    expect(screen.getByTestId('mech-bay-fix-unit-locust')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/repair-bay?unit=unit-locust',
    );
  });

  it('keeps every pilot blocker and assignment link visible alongside other reasons', () => {
    const units = [
      {
        ...SAMPLE_ROSTER_UNITS[0],
        pilotId: undefined,
        readiness: 'Damaged' as const,
        unitRef: undefined,
      },
    ];
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission: undefined,
      units,
      baseCampaignHref: '/gameplay/campaigns/campaign-1',
    });
    render(
      <MechBay
        units={units}
        repairBay={[]}
        campaignId="campaign-1"
        readinessByUnitId={
          new Map(projection.units.map((unit) => [unit.unit.unitId, unit]))
        }
      />,
    );
    expect(
      screen.getAllByText('No pilot assigned. Assign one before launch.'),
    ).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Assign pilot' })).toHaveAttribute(
      'href',
      `/gameplay/campaigns/campaign-1/personnel?intent=assign-pilot&unit=${units[0].unitId}`,
    );
  });

  it('resolves canonical weight and BV while preserving refit tonnage fallbacks', () => {
    const fixture = makeTempCatalogWithBVReport();
    const units = [
      {
        unitId: 'unit-stock-atlas',
        unitRef: 'atlas-as7-d',
        unitName: 'Atlas',
        chassisVariant: 'AS7-D',
        readiness: 'Ready',
      },
      {
        unitId: 'unit-refit-warhammer',
        unitRef: 'warhammer-whm-6r',
        unitName: 'Warhammer',
        chassisVariant: 'WHM-6R',
        readiness: 'Ready',
      },
      {
        unitId: 'unit-legacy',
        unitName: 'Legacy Unit',
        chassisVariant: 'Unknown',
        readiness: 'Ready',
      },
    ] as const;
    try {
      const rawIndex = fixture.service.getIndexSync();
      expect(rawIndex.find((entry) => entry.id === 'atlas-as7-d')?.bv).toBe(
        undefined,
      );
      expect(
        rawIndex.find((entry) => entry.id === 'warhammer-whm-6r')?.bv,
      ).toBe(undefined);
      const canonicalIndex: readonly IUnitIndexEntry[] =
        fixture.service.getIndexSyncWithBV();
      const { unitTonnageById, unitBattleValueById } =
        buildMechBayUnitLoadoutMaps({
          units,
          unitConfigurations: {
            'unit-refit-warhammer': { tonnage: 75 },
          },
          canonicalIndex,
        });

      render(
        <MechBay
          units={units}
          unitTonnageById={unitTonnageById}
          unitBattleValueById={unitBattleValueById}
          repairBay={[]}
          campaignId="campaign-1"
        />,
      );

      expect(
        screen.getByTestId('mech-bay-loadout-unit-stock-atlas'),
      ).toHaveTextContent('Weight: 100 tons');
      expect(
        screen.getByTestId('mech-bay-loadout-unit-stock-atlas'),
      ).toHaveTextContent('BV: 1,897');
      expect(
        screen.getByTestId('mech-bay-loadout-unit-refit-warhammer'),
      ).toHaveTextContent('Weight: 75 tons');
      expect(
        screen.getByTestId('mech-bay-loadout-unit-refit-warhammer'),
      ).toHaveTextContent('BV: 1,299');
      expect(
        screen.getByTestId('mech-bay-loadout-unit-legacy'),
      ).toHaveTextContent('Weight: not cataloged');
      expect(
        screen.getByTestId('mech-bay-loadout-unit-legacy'),
      ).toHaveTextContent('BV: not cataloged');
    } finally {
      fs.rmSync(fixture.baseDir, { recursive: true, force: true });
    }
  });

  it('offers no Refit for a vehicle, which the refit editor cannot open', () => {
    const [first, second] = SAMPLE_ROSTER_UNITS;
    render(
      <MechBay
        units={[{ ...first, unitRef: 'vehicles:vedette-medium-tank' }, second]}
        repairBay={[]}
        campaignId="campaign-1"
        onLaunchRefit={jest.fn()}
      />,
    );
    expect(
      screen.queryByTestId(`mech-bay-refit-${first.unitId}`),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId(`mech-bay-refit-${second.unitId}`),
    ).toBeInTheDocument();
  });

  it('hides the Refit affordance when no onLaunchRefit handler is wired', () => {
    render(
      <MechBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        campaignId="campaign-1"
      />,
    );
    expect(
      screen.queryByTestId('mech-bay-refit-unit-atlas'),
    ).not.toBeInTheDocument();
  });

  it('shows an empty state — not an error — when there are no units', () => {
    render(<MechBay units={[]} repairBay={[]} campaignId="campaign-1" />);
    expect(screen.getByTestId('bay-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('bay-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mech-bay-grid')).not.toBeInTheDocument();
  });

  // prettier-ignore
  it('resolves custom saved designs without stock substitution and keeps unresolved rows visible', () => {
    const rosterInstanceId: string = 'roster-whm-instance';
    const savedId: string = 'custom-whm-6r-saved';
    const savedName = 'Warhammer WHM-6R-Custom';
    const units = [
      { unitId: rosterInstanceId, unitRef: savedId, unitSource: 'custom' as const, unitName: savedName, chassisVariant: 'WHM-6R-Custom', readiness: 'Ready' as const, tonnage: 70 },
      { unitId: 'roster-missing', unitRef: 'custom-deleted', unitSource: 'custom' as const, unitName: 'Cached Missing', chassisVariant: 'X', readiness: 'Ready' as const, tonnage: 55 },
    ];
    const resolved = resolveMechBayLoadout({ units, canonicalIndex: [{ id: 'warhammer-whm-6r', tonnage: 70, bv: 1299 }], savedDesigns: [{ id: savedId, tonnage: 70, battleValue: 1312 }] });
    render(<MechBay units={units} unitTonnageById={resolved.unitTonnageById} unitBattleValueById={resolved.unitBattleValueById} unresolvedUnitIds={resolved.unresolvedUnitIds} customBvAvailableIds={resolved.customBvAvailableIds} repairBay={[]} campaignId="campaign-1" />);
    const heading = within(screen.getByRole('heading', { name: savedName })).getByText(savedName);
    expect(heading).toHaveAttribute('data-unit-ref', savedId);
    expect(heading).toHaveAttribute('data-unit-source', 'custom');
    expect(screen.getByTestId(`mech-bay-loadout-${rosterInstanceId}`)).toHaveTextContent('Weight: 70 tons');
    expect(screen.getByTestId(`mech-bay-loadout-${rosterInstanceId}`)).toHaveTextContent('BV: 1,312 (available)');
    expect(screen.queryByTestId(`mech-bay-unresolved-${rosterInstanceId}`)).not.toBeInTheDocument();
    expect(resolved.unitBattleValueById.get(rosterInstanceId)).toBe(1312);
    expect(resolved.unitBattleValueById.has('roster-missing')).toBe(false);
    expect(screen.getByTestId('mech-bay-unresolved-roster-missing')).toBeInTheDocument();
    expect(screen.getByTestId('mech-bay-loadout-roster-missing')).toHaveTextContent('Weight: 55 tons');
    expect(screen.getByTestId('mech-bay-loadout-roster-missing')).toHaveTextContent('BV: unavailable');
    expect(resolved.unitTonnageById.get(rosterInstanceId)).toBe(70);
  });
});
