/** What a player sees of a platoon and a squad while the battle runs. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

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
    expect(
      screen.getByRole('img', { name: '22 of 28 troopers surviving' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('small-unit-count')).toHaveTextContent('22 / 28');
    expect(screen.queryByText('Heat', { selector: 'h3' })).toBeNull();
    expect(screen.queryByTestId('armor-structure-section')).toBeNull();
    expect(screen.queryByTestId('record-sheet-heat-sinks')).toBeNull();
  });

  it('shows one row per trooper with armor left and a dead mark', () => {
    renderSheet(squadState());
    expect(screen.getByTestId('trooper-row-2')).toHaveTextContent('2 / 6');
    expect(screen.getByTestId('trooper-row-3')).toHaveTextContent('Dead');
    expect(screen.getByTestId('trooper-row-1')).not.toHaveTextContent('Dead');
    expect(screen.getByTestId('small-unit-count')).toHaveTextContent('3 / 4');
    expect(screen.queryByText('Heat', { selector: 'h3' })).toBeNull();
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
      viewerPlayerId="viewer"
      viewerSide={viewerSide}
      opponentVisibilityScopes={tier ? { [owner]: tier } : {}}
      fogContact={null}
    />,
  );
}

describe('unit inspector', () => {
  it('shows a friendly platoon by troopers, without heat or armor totals', () => {
    inspect(platoonState(9), GameSide.Player);
    expect(screen.getByTestId('small-unit-count')).toHaveTextContent('9 / 28');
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

  it('offers the leg attack to infantry only', () => {
    expect(ids('squad')).toContain('physical.leg-attack');
    expect(ids('platoon')).toContain('physical.leg-attack');
    expect(ids()).not.toContain('physical.leg-attack');
  });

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
