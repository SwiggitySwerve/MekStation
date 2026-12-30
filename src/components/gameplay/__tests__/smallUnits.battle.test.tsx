/** What a player sees of a platoon and a squad while the battle runs. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IUnitGameState } from '@/types/gameplay';

import {
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
} from '@/__fixtures__/gameplay';
import { RecordSheetBody } from '@/components/gameplay/GameplayLayout.sections';
import { buildMeleeTargets } from '@/components/gameplay/PhysicalAttackPanel.model';
import { buildCommandRegistry } from '@/components/gameplay/TacticalActionDock/useCommandRegistry';
import { TacticalUnitInspector } from '@/components/gameplay/TacticalUnitInspector';
import { GamePhase, GameSide } from '@/types/gameplay';

import { QuickView } from './RecordSheetDisplay.quickView.test-helpers';
import {
  OWN,
  platoonState,
  squadState,
  SQUAD_MAX_ARMOR,
} from './smallUnits.fixtures';

function renderSheet(state: IUnitGameState) {
  const session = createDemoSession();
  const unit = session.units.find((candidate) => candidate.id === OWN)!;
  return render(
    <RecordSheetBody
      selectedUnitId={OWN}
      selectedUnit={state}
      selectedUnitInfo={{ name: 'Foot Platoon', side: unit.side }}
      selectedUnitFromSession={unit}
      selectedUnitFogContact={null}
      maxArmor={{ [OWN]: SQUAD_MAX_ARMOR }}
      maxStructure={{}}
      unitWeapons={{}}
      pilotNames={createDemoPilotNames()}
      heatSinks={{}}
      unitSpas={createDemoUnitSpas()}
      visibleEvents={[]}
    />,
  );
}

describe('record sheet', () => {
  it('shows surviving of starting troopers for a platoon and no heat', () => {
    renderSheet(platoonState(22));
    expect(screen.getByTestId('small-unit-count')).toHaveTextContent('22/28');
    expect(screen.queryByText('Heat', { selector: 'h3' })).toBeNull();
    expect(screen.queryByTestId('armor-structure-section')).toBeNull();
    expect(screen.queryByTestId('record-sheet-heat-sinks')).toBeNull();
  });

  it('shows one row per trooper with armor left and a dead mark', () => {
    renderSheet(squadState());
    expect(screen.getByText(/^Gunnery \d+$/)).toBeVisible();
    expect(screen.getByTestId('trooper-row-2')).toHaveTextContent('2/6');
    expect(screen.getByTestId('trooper-row-3')).toHaveTextContent('Dead');
    expect(screen.getByTestId('trooper-row-1')).not.toHaveTextContent('Dead');
    expect(screen.getByTestId('small-unit-count')).toHaveTextContent('3/4');
    expect(screen.queryByText('Heat', { selector: 'h3' })).toBeNull();
  });

  it('shows squad armor in complete rows and moves Gunnery to Details', () => {
    render(<QuickView state={squadState()} maxArmor={SQUAD_MAX_ARMOR} />);
    const table = screen.getByRole('table', { name: 'Armor by trooper' });
    expect(table.closest('[data-armor-table]')).toBeVisible();
    expect(within(table).getByTestId('small-unit-count')).toHaveTextContent(
      '3/4',
    );
    expect(
      within(table).getByRole('columnheader', { name: 'Armor' }),
    ).toBeVisible();
    expect(within(table).getAllByRole('rowheader')).toHaveLength(4);
    expect(screen.getByText('Gunnery 4')).not.toBeVisible();
    const intact = within(table).getByTestId('trooper-row-1');
    expect(within(intact).getByRole('cell')).toHaveTextContent(/^6$/);
    expect(intact.querySelector('[data-points-left]')).toBeNull();
    const damaged = within(table).getByTestId('trooper-row-2');
    const points = within(damaged).getByRole('cell', { name: '2/6' });
    expect(points).toHaveAttribute('title', '2/6');
    expect(points).toHaveTextContent(/^2\/6$/);
    expect(within(points).getByText('2/6')).toHaveClass(
      'text-tactical-warning',
    );
    const lost = within(table).getByTestId('trooper-row-3');
    expect(lost).toHaveAttribute('data-lost');
    expect(lost).toHaveTextContent(/^Trooper 30$/);
    expect(within(lost).getByRole('rowheader')).toHaveAccessibleDescription(
      'Trooper lost',
    );
    const dead = within(lost).getByRole('cell', { name: '0/6' });
    expect(dead).toHaveAttribute('title', '0/6');
    expect(within(dead).getByText('0')).toHaveClass('text-tactical-danger');
    expect(lost.querySelector('svg, [data-points-left]')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect(screen.getByText('Gunnery 4')).toBeVisible();
    expect(table).not.toBeVisible();
  });

  it('distinguishes a living trooper with stripped armor from a loss', () => {
    const state = squadState();
    const combat = state.combatState;
    if (combat?.kind !== 'squad') throw new Error('Expected squad fixture');
    const troopers = combat.state.troopers.map((trooper, index) =>
      index === 0 ? { ...trooper, armorRemaining: 0 } : trooper,
    );
    render(
      <QuickView
        state={{
          ...state,
          combatState: { ...combat, state: { ...combat.state, troopers } },
        }}
        maxArmor={SQUAD_MAX_ARMOR}
      />,
    );
    const row = screen.getByTestId('trooper-row-1');
    expect(row).not.toHaveAttribute('data-lost');
    const points = within(row).getByRole('cell', { name: '0/6' });
    expect(points).toHaveAttribute('title', '0/6');
    expect(points).toHaveTextContent(/^0\/6$/);
    expect(within(points).getByText('0/6')).toHaveClass('text-tactical-danger');
    expect(row.querySelector('[data-points-left]')).toBeNull();
  });
});

function inspect(state: IUnitGameState, viewerSide: GameSide, tier?: 'exact') {
  const demo = createDemoSession();
  const session = {
    ...demo,
    currentState: {
      ...demo.currentState,
      units: { ...demo.currentState.units, [OWN]: state },
    },
  };
  const owner = session.sideOwners?.[state.side] ?? String(state.side);
  return render(
    <TacticalUnitInspector
      inspectedUnitId={OWN}
      session={session}
      viewerSide={viewerSide}
      opponentVisibilityScopes={tier ? { [owner]: tier } : {}}
      fogContact={null}
    />,
  );
}

describe('unit inspector', () => {
  it('shows a friendly platoon by troopers, without heat or armor totals', () => {
    inspect(platoonState(9), GameSide.Player);
    expect(screen.getByTestId('small-unit-count')).toHaveTextContent('9/28');
    expect(screen.queryByTestId('inspector-heat')).toBeNull();
    expect(screen.queryByTestId('inspector-armor')).toBeNull();
    expect(screen.queryByText(/location\(s\) destroyed/)).toBeNull();
  });

  it('shows an exact enemy squad by trooper', () => {
    inspect(squadState(), GameSide.Opponent, 'exact');
    expect(screen.getByTestId('trooper-row-3')).toHaveTextContent('Dead');
    expect(screen.queryByTestId('inspector-heat')).toBeNull();
  });

  it('bands a rough enemy platoon by troopers left, not by its zero armor', () => {
    inspect(platoonState(2), GameSide.Opponent);
    expect(screen.getByTestId('inspector-damage-band')).toHaveTextContent(
      'Crippled',
    );
  });
});

describe('order commands', () => {
  const ids = (activeUnitSmallKind?: 'platoon' | 'squad' | 'proto') =>
    [
      GamePhase.Movement,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    ].flatMap((phase) =>
      buildCommandRegistry(
        {
          activeUnitId: OWN,
          selectedUnitId: OWN,
          targetUnitId: 'enemy',
          hoveredHex: null,
          phase,
          canAct: true,
          ...(activeUnitSmallKind ? { activeUnitSmallKind } : {}),
        } as Parameters<typeof buildCommandRegistry>[0],
        'combat',
      ).map((command) => command.id),
    );

  it('offers a ProtoMech its twist and its frenzy, no posture or other melee', () => {
    const offered = ids('proto');
    expect(offered).toContain('facing.torso-twist');
    expect(offered).not.toContain('movement.goProne');
    expect(offered.filter((id) => id.startsWith('physical.'))).toEqual([
      'physical.frenzy',
    ]);
    expect(ids('squad')).not.toContain('physical.frenzy');
  });

  it.each(['platoon', 'squad'] as const)(
    'offers a %s no posture, twist, punch or kick',
    (kind) => {
      expect(ids()).toEqual(
        expect.arrayContaining([
          'movement.stand',
          'facing.torso-twist',
          'physical.punch',
        ]),
      );
      for (const id of [
        'movement.stand',
        'movement.goProne',
        'movement.hullDown',
        'facing.torso-twist',
        'physical.punch',
        'physical.kick',
      ])
        expect(ids(kind)).not.toContain(id);
      expect(ids(kind)).toContain('facing.rotate-left');
    },
  );

  it("offers a squad and a 'Mech the enemy in their own hex as a melee target", () => {
    const session = createDemoSession();
    const { units } = session.currentState;
    const enemy = Object.values(units).find(
      ({ side }) => side !== GameSide.Player,
    )!;
    const targetsOf = (state: IUnitGameState) =>
      buildMeleeTargets({
        selected: {
          id: OWN,
          state: { ...state, side: GameSide.Player, position: enemy.position },
          unit: {
            ...session.units.find(({ id }) => id === OWN)!,
            side: GameSide.Player,
          },
        },
        session,
      }).map(({ id }) => id);
    expect(targetsOf(squadState())).toContain(enemy.id);
    expect(targetsOf(units[OWN])).toContain(enemy.id);
  });
});
