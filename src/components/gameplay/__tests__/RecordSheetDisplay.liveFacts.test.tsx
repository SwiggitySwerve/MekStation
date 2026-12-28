/**
 * The in-game record sheet shows the unit's CURRENT facts, not the
 * adoption-time snapshot. The store's weapon rows are derived once when the
 * session is adopted, so weapons destroyed or jammed during play, and heat
 * sinks lost to critical hits, must be read from live unit state through the
 * shared owners (`getLiveWeaponLegality`, `workingHeatSinkCapacity`).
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
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';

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
  it('names each weapon column and keeps ammunition with its own weapon', () => {
    renderSheet({});
    const table = screen.getByRole('table', { name: 'Weapons' });
    expect(
      Array.from(
        table.querySelectorAll('[role="columnheader"]'),
        (cell) => cell.textContent,
      ),
    ).toEqual(['Weapon', 'Loc', 'Heat', 'Dmg', 'Range']);
    const ammo = screen.getAllByTestId(/^weapon-ammo-/);
    expect(ammo.length).toBeGreaterThan(0);
    for (const counter of ammo) {
      const name = counter.closest('[role="rowheader"]');
      expect(
        name?.querySelector('[data-testid^="weapon-name-"]'),
      ).toBeInTheDocument();
      expect(counter).toHaveTextContent(/^Ammo \d+$/);
    }
  });

  it('marks a weapon destroyed by a critical hit during play', () => {
    renderSheet({
      componentDamage: {
        ...buildDefaultComponentDamageState(),
        weaponsDestroyed: ['weapon-1'],
      },
    });
    expect(screen.getByTestId('weapon-row-weapon-1')).toHaveAttribute(
      'data-destroyed',
      'true',
    );
    const mark = screen.getByTestId('weapon-destroyed-weapon-1');
    // The name is struck through, the word that says why is not.
    expect(mark.closest('.line-through')).toBeNull();
    expect(screen.getByTestId('weapon-name-weapon-1')).toHaveClass(
      'line-through',
    );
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
    expect(screen.getByTestId('weapon-jammed-weapon-1')).toBeInTheDocument();
  });
});

describe('record sheet heat dissipation follows the working sinks', () => {
  it('subtracts heat sinks destroyed by critical hits', () => {
    renderSheet({
      componentDamage: {
        ...buildDefaultComponentDamageState(),
        heatSinksDestroyed: 3,
      },
    });
    expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
      'Dissipation: 17 heat/turn',
    );
  });
});
