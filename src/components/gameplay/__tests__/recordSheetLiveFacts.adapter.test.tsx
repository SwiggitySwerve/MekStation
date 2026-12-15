/**
 * One live-facts owner feeds the record sheet and the attack preview.
 *
 * - Heat: the attack composer's ledger and the record sheet both show the
 *   dissipation the heat phase applies (`workingHeatSinkCapacity` over
 *   `heatSinks ?? 10`, as `gameSessionHeat.sources.ts` computes it), not the
 *   raw sink count.
 * - Locations: the sheet lists the unit's real combat locations. A quad's
 *   front legs occupy its arm locations (`hitLocation.ts`, MegaMek 48fcb2f64
 *   QuadMek.java:570-578), a tripod adds its center leg, and families whose
 *   armor lives in `combatState` get an explicit unavailable state instead of
 *   eight invented 0/0 BattleMech rows.
 *
 * @spec openspec/specs/heat-management-system/spec.md
 * @spec openspec/specs/armor-diagram/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { RecordSheetBody } from '@/components/gameplay/GameplayLayout.sections';
import { createDefaultComponentDamage } from '@/utils/gameplay/gameSessionPSRResolution';

import {
  GamePhase,
  GameplayLayout,
  createDemoSession,
  createInteractiveSessionStub,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

const OWN = 'unit-player-1';

function sessionWith(
  unitOverrides: Partial<IGameUnit>,
  stateOverrides: Partial<IUnitGameState>,
) {
  const base = createDemoSession();
  return {
    ...base,
    units: base.units.map((unit) =>
      unit.id === OWN ? { ...unit, ...unitOverrides } : unit,
    ),
    currentState: {
      ...base.currentState,
      phase: GamePhase.WeaponAttack,
      units: {
        ...base.currentState.units,
        [OWN]: { ...base.currentState.units[OWN], ...stateOverrides },
      },
    },
  };
}

function renderPreview(
  session: ReturnType<typeof sessionWith>,
  heatSinks: Record<string, number>,
) {
  return render(
    <GameplayLayout
      session={session}
      selectedUnitId={OWN}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      heatSinks={heatSinks}
      interactiveSession={createInteractiveSessionStub(session)}
    />,
  );
}

function ledgerDissipation(): number {
  const total = Number(
    within(screen.getByTestId('ledger-total-heat')).getByText(/^-?\d+$/)
      .textContent,
  );
  const net = Number(
    within(screen.getByTestId('ledger-net-heat'))
      .getByText(/^[+-]?\d+$/)
      .textContent?.replace('+', ''),
  );
  return total - net;
}

function renderSheet(
  session: ReturnType<typeof sessionWith>,
  heatSinks: Record<string, number>,
  maxArmor: Record<string, Record<string, number>> = createDemoMaxArmor(),
  maxStructure: Record<
    string,
    Record<string, number>
  > = createDemoMaxStructure(),
) {
  const unit = session.units.find((candidate) => candidate.id === OWN)!;
  return render(
    <RecordSheetBody
      selectedUnitId={OWN}
      selectedUnit={session.currentState.units[OWN]}
      selectedUnitInfo={{ name: unit.name, side: unit.side }}
      selectedUnitFromSession={unit}
      selectedUnitFogContact={null}
      maxArmor={maxArmor}
      maxStructure={maxStructure}
      unitWeapons={createDemoWeapons()}
      pilotNames={createDemoPilotNames()}
      heatSinks={heatSinks}
      unitSpas={createDemoUnitSpas()}
      visibleEvents={[]}
    />,
  );
}

describe('attack preview and record sheet share working dissipation', () => {
  const damaged = {
    componentDamage: {
      ...createDefaultComponentDamage(),
      heatSinksDestroyed: 3,
    },
  };

  it('previews double sinks less destroyed sinks, matching the sheet', () => {
    const session = sessionWith({ heatSinkType: 'double' }, damaged);
    const { unmount } = renderPreview(session, { [OWN]: 20 });
    // (20 - 3) double sinks dissipate 34 heat per turn.
    expect(ledgerDissipation()).toBe(34);
    unmount();

    renderSheet(session, { [OWN]: 20 });
    expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
      'Dissipation: 34 heat/turn',
    );
  });

  it('uses the heat phase default of 10 sinks when the count is unknown', () => {
    const session = sessionWith({}, {});
    const { unmount } = renderPreview(session, {});
    expect(ledgerDissipation()).toBe(10);
    unmount();

    renderSheet(session, {});
    expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
      'Dissipation: 10 heat/turn',
    );
  });
});

describe('record sheet lists the unit family real locations', () => {
  it('labels a quad front legs on its arm locations and rear legs on its legs', () => {
    renderSheet(sessionWith({}, { isQuad: true }), { [OWN]: 20 });
    expect(screen.getByTestId('location-row-left_arm')).toHaveTextContent(
      'Front Left Leg',
    );
    expect(screen.getByTestId('location-row-right_arm')).toHaveTextContent(
      'Front Right Leg',
    );
    expect(screen.getByTestId('location-row-left_leg')).toHaveTextContent(
      'Rear Left Leg',
    );
    expect(screen.getByTestId('location-row-right_leg')).toHaveTextContent(
      'Rear Right Leg',
    );
    expect(screen.queryByText('Left Arm')).toBeNull();
    expect(screen.getByTestId('location-row-center_torso')).toHaveTextContent(
      'Center Torso',
    );
    // Torsos keep their rear armor; legs have none.
    expect(
      screen.getByTestId('location-armor-center_torso_rear'),
    ).toHaveTextContent('12/14');
    expect(screen.queryByTestId('location-armor-left_arm_rear')).toBeNull();
  });

  it('adds a tripod center leg from its live state', () => {
    const maxArmor = createDemoMaxArmor();
    const maxStructure = createDemoMaxStructure();
    const session = sessionWith(
      {},
      {
        isTripod: true,
        armor: {
          ...createDemoSession().currentState.units[OWN].armor,
          center_leg: 21,
        },
        structure: {
          ...createDemoSession().currentState.units[OWN].structure,
          center_leg: 11,
        },
      },
    );
    renderSheet(
      session,
      { [OWN]: 20 },
      { ...maxArmor, [OWN]: { ...maxArmor[OWN], center_leg: 30 } },
      { ...maxStructure, [OWN]: { ...maxStructure[OWN], center_leg: 21 } },
    );
    const row = screen.getByTestId('location-row-center_leg');
    expect(row).toHaveTextContent('Center Leg');
    expect(row).toHaveTextContent('21/30');
    expect(row).toHaveTextContent('11/21');
  });

  it('shows an explicit unavailable state for a non-mech family', () => {
    renderSheet(
      sessionWith({}, { combatState: { kind: 'vehicle', state: {} } as never }),
      { [OWN]: 20 },
    );
    const section = screen.getByTestId('armor-structure-section');
    expect(
      within(section).getByTestId('armor-structure-unavailable'),
    ).toHaveAttribute('data-reason', 'family');
    expect(within(section).queryAllByTestId(/^location-row-/)).toHaveLength(0);
  });

  it('shows an explicit unavailable state when maxima are absent', () => {
    renderSheet(sessionWith({}, {}), { [OWN]: 20 }, {}, {});
    const section = screen.getByTestId('armor-structure-section');
    expect(
      within(section).getByTestId('armor-structure-unavailable'),
    ).toHaveAttribute('data-reason', 'missing-facts');
    expect(within(section).queryAllByTestId(/^location-row-/)).toHaveLength(0);
  });
});
