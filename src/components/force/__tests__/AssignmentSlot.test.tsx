import { render, screen, within } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IAssignment, IForce } from '@/types/force';
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { AssignmentSlot } from '@/components/force/AssignmentSlot';
import { ForceBuilder } from '@/components/force/ForceBuilder';
import { buildUnitMap } from '@/components/gameplay/pages/forces/detail/ForceDetailPage.helpers';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const infantryIndex = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), 'public/data/units/infantry/index.json'),
    'utf8',
  ),
) as {
  units: Array<{
    id: string;
    chassis: string;
    model: string;
    tonnage: number;
    path: string;
  }>;
};

const realInfantry = infantryIndex.units.find(
  (row) => row.id === 'aa-jump-infantry-292nd-league-regulars',
);
if (!realInfantry) {
  throw new Error('Expected shipped infantry entry');
}

const baseAssignment: IAssignment = {
  id: 'slot-1',
  pilotId: null,
  unitId: 'infantry:aa-jump-infantry-292nd-league-regulars',
  position: ForcePosition.Member,
  slot: 1,
};

describe('AssignmentSlot — known zero tonnage/BV vs unavailable absent values', () => {
  it('renders known 0t and 0 BV cleanly without leaking bare React zero text nodes', () => {
    const { container } = render(
      <AssignmentSlot
        assignment={baseAssignment}
        unitName="Zero BV Platoon"
        unitTonnage={0}
        unitBV={0}
      />,
    );

    expect(screen.getByText('Zero BV Platoon')).toBeInTheDocument();
    expect(screen.getByText('0t')).toBeInTheDocument();
    expect(screen.getByText('0 BV')).toBeInTheDocument();
    expect(container.textContent).not.toContain('00');
  });

  it('renders known 0t while keeping absent BV unavailable (never fabricates 0 BV)', () => {
    render(
      <AssignmentSlot
        assignment={baseAssignment}
        unitName="AA Jump Infantry 292nd League Regulars"
        unitTonnage={0}
        unitBV={undefined}
      />,
    );

    expect(
      screen.getByText('AA Jump Infantry 292nd League Regulars'),
    ).toBeInTheDocument();
    expect(screen.getByText('0t')).toBeInTheDocument();
    expect(screen.queryByText(/BV/)).not.toBeInTheDocument();
  });

  it('renders known 0 BV while keeping absent tonnage unavailable (never fabricates 0t)', () => {
    render(
      <AssignmentSlot
        assignment={baseAssignment}
        unitName="Destroyed Carcass"
        unitTonnage={undefined}
        unitBV={0}
      />,
    );

    expect(screen.getByText('Destroyed Carcass')).toBeInTheDocument();
    expect(screen.getByText('0 BV')).toBeInTheDocument();
    expect(screen.queryByText(/\dt$/)).not.toBeInTheDocument();
  });

  it.each([
    { label: 'undefined values', tonnage: undefined, bv: undefined },
    {
      label: 'non-finite values',
      tonnage: Number.NaN,
      bv: Number.POSITIVE_INFINITY,
    },
    { label: 'negative values', tonnage: -10, bv: -1 },
  ])('keeps tonnage and BV unavailable for $label', ({ tonnage, bv }) => {
    const { container } = render(
      <AssignmentSlot
        assignment={baseAssignment}
        unitName="Unavailable Stats Unit"
        unitTonnage={tonnage}
        unitBV={bv}
      />,
    );

    expect(screen.getByText('Unavailable Stats Unit')).toBeInTheDocument();
    expect(screen.queryByText(/BV/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\dt$/)).not.toBeInTheDocument();
    expect(container.textContent).not.toContain('NaN');
    expect(container.textContent).not.toContain('Infinity');
  });

  it('renders positive tonnage/BV and normalizes -0 to 0t and 0 BV', () => {
    const { rerender } = render(
      <AssignmentSlot
        assignment={baseAssignment}
        unitName="Atlas AS7-D"
        unitTonnage={100}
        unitBV={1897}
      />,
    );

    expect(screen.getByText('100t')).toBeInTheDocument();
    expect(screen.getByText('1897 BV')).toBeInTheDocument();

    rerender(
      <AssignmentSlot
        assignment={baseAssignment}
        unitName="Negative Zero Platoon"
        unitTonnage={-0}
        unitBV={-0}
      />,
    );

    expect(screen.getByText('0t')).toBeInTheDocument();
    expect(screen.getByText('0 BV')).toBeInTheDocument();
    expect(screen.queryByText('-0t')).not.toBeInTheDocument();
    expect(screen.queryByText('-0 BV')).not.toBeInTheDocument();
  });

  it('renders real ForceBuilder + buildUnitMap slots with shipped 0t Infantry, 0 BV custom unit, and duplicate-ID families', () => {
    const entries: IUnitIndexEntry[] = [
      {
        id: realInfantry.id,
        family: 'infantry',
        name: `${realInfantry.chassis} ${realInfantry.model}`,
        chassis: realInfantry.chassis,
        variant: realInfantry.model,
        tonnage: realInfantry.tonnage,
        techBase: TechBase.INNER_SPHERE,
        weightClass: WeightClass.LIGHT,
        unitType: UnitType.INFANTRY,
        filePath: `/data/units/infantry/${realInfantry.path}`,
      },
      {
        id: 'zero-bv-platoon',
        family: 'infantry',
        name: 'Zero BV Platoon',
        chassis: 'Zero BV',
        variant: 'Platoon',
        tonnage: 0,
        bv: 0,
        techBase: TechBase.INNER_SPHERE,
        weightClass: WeightClass.LIGHT,
        unitType: UnitType.INFANTRY,
        filePath: '',
      },
      {
        id: 'tomahawk-c',
        name: 'Tomahawk C',
        chassis: 'Tomahawk',
        variant: 'C',
        tonnage: 100,
        techBase: TechBase.CLAN,
        weightClass: WeightClass.ASSAULT,
        unitType: UnitType.BATTLEMECH,
        filePath:
          '/data/units/battlemechs/4-clan-invasion/advanced/Tomahawk C.json',
      },
      {
        id: 'tomahawk-c',
        family: 'aerospace',
        name: "Tomahawk 'C'",
        chassis: 'Tomahawk',
        variant: "'C'",
        tonnage: 45,
        bv: 1200,
        techBase: TechBase.CLAN,
        weightClass: WeightClass.LIGHT,
        unitType: UnitType.AEROSPACE,
        filePath: "/data/units/aerospace/Tomahawk 'C'.json",
      },
    ];

    const unitMap = buildUnitMap(entries);
    const force: IForce = {
      id: 'force-1',
      name: 'Combined Arms Lance',
      forceType: ForceType.Lance,
      status: ForceStatus.Active,
      childIds: [],
      assignments: [
        {
          id: 'slot-1',
          pilotId: null,
          unitId: `infantry:${realInfantry.id}`,
          position: ForcePosition.Commander,
          slot: 1,
        },
        {
          id: 'slot-2',
          pilotId: null,
          unitId: 'infantry:zero-bv-platoon',
          position: ForcePosition.Lead,
          slot: 2,
        },
        {
          id: 'slot-3',
          pilotId: null,
          unitId: 'battlemechs:tomahawk-c',
          position: ForcePosition.Member,
          slot: 3,
        },
        {
          id: 'slot-4',
          pilotId: null,
          unitId: 'aerospace:tomahawk-c',
          position: ForcePosition.Scout,
          slot: 4,
        },
      ],
      stats: {
        complete: true,
        missingUnits: [],
        totalBV: 1200,
        totalTonnage: 145,
        assignedPilots: 0,
        assignedUnits: 4,
        emptySlots: 0,
        averageSkill: null,
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    render(<ForceBuilder force={force} pilots={new Map()} units={unitMap} />);

    const slot1 = screen.getByText('#1').closest('.group') as HTMLElement;
    expect(
      within(slot1).getByText('AA Jump Infantry 292nd League Regulars'),
    ).toBeInTheDocument();
    expect(within(slot1).getByText('0t')).toBeInTheDocument();
    expect(within(slot1).queryByText(/BV/)).not.toBeInTheDocument();

    const slot2 = screen.getByText('#2').closest('.group') as HTMLElement;
    expect(within(slot2).getByText('Zero BV Platoon')).toBeInTheDocument();
    expect(within(slot2).getByText('0t')).toBeInTheDocument();
    expect(within(slot2).getByText('0 BV')).toBeInTheDocument();

    const slot3 = screen.getByText('#3').closest('.group') as HTMLElement;
    expect(within(slot3).getByText('Tomahawk C')).toBeInTheDocument();
    expect(within(slot3).getByText('100t')).toBeInTheDocument();
    expect(within(slot3).queryByText(/BV/)).not.toBeInTheDocument();

    const slot4 = screen.getByText('#4').closest('.group') as HTMLElement;
    expect(within(slot4).getByText("Tomahawk 'C'")).toBeInTheDocument();
    expect(within(slot4).getByText('45t')).toBeInTheDocument();
    expect(within(slot4).getByText('1200 BV')).toBeInTheDocument();
  });
});
