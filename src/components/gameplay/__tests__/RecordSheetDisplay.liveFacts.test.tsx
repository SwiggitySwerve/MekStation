/**
 * The in-game record sheet shows the unit's CURRENT facts, not the
 * adoption-time snapshot. The store's weapon rows are derived once when the
 * session is adopted, so weapons destroyed or jammed during play, and heat
 * sinks lost to critical hits, must be read from live unit state through the
 * shared owners (`getLiveWeaponLegality`, `workingHeatSinkCapacity`).
 *
 * @spec openspec/specs/critical-hit-resolution/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/heat-management-system/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import {
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { RecordSheetBody } from '@/components/gameplay/GameplayLayout.sections';
import { createDefaultComponentDamage } from '@/utils/gameplay/gameSessionPSRResolution';

const OWN = 'unit-player-1';

function renderSheet(
  stateOverrides: Record<string, unknown>,
  unitOverrides: Record<string, unknown> = {},
) {
  const session = createDemoSession();
  const unit = {
    ...session.units.find((candidate) => candidate.id === OWN)!,
    ...unitOverrides,
  };
  const state = { ...session.currentState.units[OWN], ...stateOverrides };
  return render(
    <RecordSheetBody
      selectedUnitId={OWN}
      selectedUnit={state}
      selectedUnitInfo={{ name: unit.name, side: unit.side }}
      selectedUnitFromSession={unit}
      selectedUnitFogContact={null}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      unitWeapons={createDemoWeapons()}
      pilotNames={createDemoPilotNames()}
      heatSinks={createDemoHeatSinks()}
      unitSpas={createDemoUnitSpas()}
      visibleEvents={[]}
    />,
  );
}

it.each([
  [1, '1 hex'],
  [2, '2 hexes'],
] as const)(
  'reports a distance of %s on the live sheet',
  (hexesMovedThisTurn, label) => {
    renderSheet({ hexesMovedThisTurn });
    expect(screen.getByTestId('movement-info')).toHaveTextContent(
      '(' + label + ')',
    );
  },
);

describe('record sheet weapons follow live critical damage', () => {
  it('marks a weapon destroyed by a critical hit during play', () => {
    renderSheet({
      componentDamage: {
        ...createDefaultComponentDamage(),
        weaponsDestroyed: ['weapon-1'],
      },
    });
    expect(screen.getByTestId('weapon-row-weapon-1')).toHaveAttribute(
      'data-destroyed',
      'true',
    );
    // WeaponRow renders its badges in both the mobile and desktop layouts.
    expect(
      screen.getAllByTestId('weapon-destroyed-weapon-1').length,
    ).toBeGreaterThan(0);
    expect(screen.getByTestId('weapon-row-weapon-3')).toHaveAttribute(
      'data-destroyed',
      'false',
    );
  });

  it('marks a weapon mounted in a destroyed location as destroyed', () => {
    renderSheet({ destroyedLocations: ['left_torso'] });
    expect(screen.getByTestId('weapon-row-weapon-2')).toHaveAttribute(
      'data-destroyed',
      'true',
    );
    expect(screen.getByTestId('weapon-row-weapon-4')).toHaveAttribute(
      'data-destroyed',
      'true',
    );
    expect(screen.getByTestId('weapon-row-weapon-1')).toHaveAttribute(
      'data-destroyed',
      'false',
    );
  });

  it('shows a jammed weapon as jammed, not destroyed', () => {
    renderSheet({ jammedWeapons: ['weapon-1'] });
    const row = screen.getByTestId('weapon-row-weapon-1');
    expect(row).toHaveAttribute('data-jammed', 'true');
    expect(row).toHaveAttribute('data-destroyed', 'false');
    expect(
      screen.getAllByTestId('weapon-jammed-weapon-1').length,
    ).toBeGreaterThan(0);
  });
});

describe('record sheet heat dissipation follows the working sinks', () => {
  it('doubles dissipation for double heat sinks', () => {
    renderSheet({}, { heatSinkType: 'double' });
    // 20 double sinks dissipate 40 heat per turn.
    expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
      'Dissipation: 40 heat/turn',
    );
  });

  it('subtracts heat sinks destroyed by critical hits', () => {
    renderSheet({
      componentDamage: {
        ...createDefaultComponentDamage(),
        heatSinksDestroyed: 3,
      },
    });
    expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
      'Dissipation: 17 heat/turn',
    );
  });

  it('keeps single-sink dissipation equal to the sink count', () => {
    renderSheet({});
    expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
      'Dissipation: 20 heat/turn',
    );
  });
});
