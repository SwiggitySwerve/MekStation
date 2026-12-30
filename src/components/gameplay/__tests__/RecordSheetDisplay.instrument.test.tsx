/**
 * The friendly right-rail record sheet reads as one accessible instrument:
 * a named region, a heat meter, an aligned armor/structure table with a
 * rear column, and a numeric wound readout. Values come from the same
 * props and live projection as before; only their presentation changed.
 */
import '@testing-library/jest-dom';
import { cleanup, render, screen, within } from '@testing-library/react';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoSession,
} from '@/__fixtures__/gameplay';
import { MAX_HEAT } from '@/constants/heat';
import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';

import { RecordSheetBody } from '../GameplayLayout.sections';
import { RecordSheetDisplay } from '../RecordSheetDisplay';

const OWN = 'unit-player-1';
const AERO = {
  kind: 'aero' as const,
  state: createAerospaceCombatState({
    maxSI: 10,
    armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
    heatSinks: 20,
    fuelPoints: 100,
    safeThrust: 3,
    maxThrust: 5,
  }),
};

function renderSheet(
  overrides: {
    heat?: number;
    lifeSupport?: number;
    heatToCome?: number;
    combatState?: IUnitGameState['combatState'];
  } = {},
) {
  const session = createDemoSession();
  const base = session.currentState.units[OWN];
  const state = {
    ...base,
    combatState: overrides.combatState,
    heat: overrides.heat ?? 9,
    componentDamage: {
      ...DEFAULT_COMPONENT_DAMAGE,
      lifeSupport: overrides.lifeSupport ?? 0,
    },
    pilotWounds: 2,
    armor: { ...base.armor, center_torso: 11, center_torso_rear: 4 },
    structure: { ...base.structure, center_torso: 7 },
  };
  const maxArmor = createDemoMaxArmor()[OWN];
  const maxStructure = createDemoMaxStructure()[OWN];
  render(
    <RecordSheetDisplay
      unitName="Atlas"
      designation="AS7-D"
      state={state}
      maxArmor={maxArmor}
      maxStructure={maxStructure}
      weapons={[]}
      pilotName="Regular"
      gunnery={4}
      piloting={5}
      heatSinks={20}
      heatToCome={overrides.heatToCome}
      side={GameSide.Player}
    />,
  );
  return { maxArmor, maxStructure };
}

describe('friendly record sheet instrument', () => {
  it('explains an empty weapon list without an empty table', () => {
    renderSheet();
    const section = within(screen.getByTestId('weapons-section'));
    expect(section.getByText('No weapons')).toBeVisible();
    expect(section.queryByRole('table')).toBeNull();
  });

  it('is a named region keyed to the selected unit', () => {
    renderSheet();
    const region = screen.getByRole('region', { name: 'Atlas record sheet' });
    expect(region).toHaveAttribute('data-testid', 'record-sheet');
  });

  it('labels the selected unit’s movement for this round', () => {
    renderSheet();
    expect(screen.getByTestId('movement-info')).toHaveTextContent(
      'Movement this round:',
    );
  });

  it('exposes live heat as a meter against the heat scale', () => {
    renderSheet();
    const meter = screen.getByRole('meter', { name: 'Heat' });
    expect(meter).toHaveAttribute('aria-valuenow', '9');
    expect(meter).toHaveAttribute('aria-valuemin', '0');
    expect(meter).toHaveAttribute('aria-valuemax', String(MAX_HEAT));
    expect(meter).toHaveAttribute('aria-valuetext', `9 of ${MAX_HEAT}`);
  });

  it('shows heat still to come beside the heat, and nothing without it', () => {
    renderSheet({ heatToCome: 5 });
    expect(screen.getByTestId('heat-value')).toHaveTextContent(/^9$/);
    const toCome = screen.getByRole('img', {
      name: 'Heat to come this round: +5',
    });
    expect(toCome).toHaveTextContent('+5');
    expect(toCome).toHaveAttribute('title', 'Heat to come this round: +5');
    expect(toCome.querySelector('[data-icon-name="flame"]')).not.toBeNull();

    cleanup();
    renderSheet();
    expect(screen.queryByTestId('heat-to-come')).toBeNull();
  });

  it('lays armor, rear armor and structure out as one aligned table', () => {
    const { maxArmor, maxStructure } = renderSheet();
    const table = screen.getByRole('table', {
      name: 'Armor and structure by location',
    });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Location', 'Armor', 'Rear', 'Structure']);

    const ct = within(table).getByTestId('location-row-center_torso');
    expect(ct).toHaveAttribute('role', 'row');
    expect(within(ct).getByRole('rowheader')).toHaveTextContent('Center Torso');
    expect(
      within(ct)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([
      `11/${maxArmor.center_torso}`,
      `4/${maxArmor.center_torso_rear}`,
      `7/${maxStructure.center_torso}`,
    ]);

    // A location without rear armor keeps its column with an explicit
    // "no rear armor" cell rather than shifting structure left.
    const head = within(table).getByTestId('location-row-head');
    const headCells = within(head).getAllByRole('cell');
    expect(headCells).toHaveLength(3);
    expect(headCells[1]).toHaveAccessibleName('No rear armor');
    expect(headCells[2]).toHaveTextContent(
      new RegExp(`^${maxStructure.head}$`),
    );
  });

  it('reads pilot wounds as a number as well as pips', () => {
    renderSheet();
    expect(
      screen.getByTestId('pilot-gunnery').querySelector('dt'),
    ).not.toHaveClass('uppercase');
    const wounds = screen.getByRole('group', { name: 'Wounds: 2 of 6' });
    expect(wounds).toHaveAttribute('data-testid', 'pilot-wounds');
    expect(wounds).toHaveTextContent('2/6');
  });

  it('names the movement points heat takes', () => {
    renderSheet({ heat: 11 });
    expect(screen.getByTestId('heat-effects')).toHaveTextContent(
      '-2 walking MP',
    );
  });

  it('names no movement loss for an aerospace unit, which heat does not slow', () => {
    renderSheet({ heat: 11, combatState: AERO });
    expect(screen.getByTestId('heat-effects')).toHaveTextContent(
      /^\+1 to-hit penalty$/,
    );
  });

  it('warns of pilot heat damage only with damaged life support', () => {
    renderSheet({ heat: 16, lifeSupport: 1 });
    expect(screen.getByTestId('heat-effects')).toHaveTextContent(
      'Pilot heat damage (1 pt)',
    );
  });
});

describe('record sheet across a selection change', () => {
  it("does not read another unit's earlier wounds as a new hit", () => {
    const session = createDemoSession();
    const [first, second] = session.units;
    const sheet = (unit: (typeof session.units)[number]) => (
      <RecordSheetBody
        selectedUnitId={unit.id}
        selectedUnit={session.currentState.units[unit.id]!}
        selectedUnitInfo={{ name: unit.name, side: unit.side }}
        selectedUnitFromSession={unit}
        selectedUnitFogContact={null}
        maxArmor={createDemoMaxArmor()}
        maxStructure={createDemoMaxStructure()}
        unitWeapons={{}}
        pilotNames={{}}
        heatSinks={{}}
        unitSpas={{}}
        visibleEvents={[
          {
            id: 'hit',
            type: GameEventType.PilotHit,
            payload: { unitId: second!.id },
          } as unknown as IGameEvent,
        ]}
      />
    );
    const { rerender } = render(sheet(first!));
    rerender(sheet(second!));
    expect(screen.getByTestId('pilot-wounds')).not.toHaveAttribute(
      'data-pulsing',
    );
  });
});
