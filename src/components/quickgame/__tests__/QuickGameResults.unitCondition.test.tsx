/**
 * Units tab condition and exit display.
 *
 * A Quick Game Wolverine that retreated after 23 turns showed "Operational,
 * 99% armor", and a damaged opponent showed 100%. The damage bucket overrode
 * the exit, the demo wrapper's short keys (`ct`, `lt`) matched only `head` in
 * live state, and generated opponents carry empty wrapper maxima. The row
 * must read the exit from the unit lifecycle and measure armor and structure
 * against the opening's recorded construction maxima, with rear armor, and
 * say "unavailable" rather than 100% when no valid maxima exist.
 */

import { render, screen, within } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { IGameSession, IGameUnit } from '@/types/gameplay';
import type {
  IQuickGameInstance,
  IQuickGameUnit,
} from '@/types/quickgame/QuickGameInterfaces';

import { GameSide, GameStatus } from '@/types/gameplay';
import { QuickGameStep } from '@/types/quickgame/QuickGameInterfaces';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

import { deriveQuickGameResults } from '../quickGameResults.derived';
import { ResultsTabPanels } from '../QuickGameResultsPanels';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const RECORDED_ARMOR = {
  head: 9,
  center_torso: 25,
  center_torso_rear: 8,
  left_torso: 18,
  left_torso_rear: 6,
  right_torso: 18,
  right_torso_rear: 6,
  left_arm: 16,
  right_arm: 16,
  left_leg: 22,
  right_leg: 22,
};

const RECORDED_STRUCTURE = {
  head: 3,
  center_torso: 18,
  left_torso: 13,
  right_torso: 13,
  left_arm: 9,
  right_arm: 9,
  left_leg: 13,
  right_leg: 13,
};

const DEMO_SHORT_KEY_ARMOR = {
  head: 9,
  ct: 25,
  lt: 18,
  rt: 18,
  la: 16,
  ra: 16,
  ll: 22,
  rl: 22,
};

const DEMO_SHORT_KEY_STRUCTURE = {
  head: 3,
  ct: 18,
  lt: 13,
  rt: 13,
  la: 9,
  ra: 9,
  ll: 13,
  rl: 13,
};

function gameUnit(id: string, side: GameSide, recorded: boolean): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
    ...(recorded
      ? {
          armorByLocation: RECORDED_ARMOR,
          structureByLocation: RECORDED_STRUCTURE,
        }
      : {}),
  };
}

function quickUnit(
  instanceId: string,
  name: string,
  maxArmor: Record<string, number>,
  maxStructure: Record<string, number>,
): IQuickGameUnit {
  return {
    instanceId,
    sourceUnitId: `${instanceId}-source`,
    name,
    chassis: name,
    variant: '',
    bv: 1000,
    tonnage: 45,
    gunnery: 4,
    piloting: 5,
    maxArmor,
    maxStructure,
    armor: { ...maxArmor },
    structure: { ...maxStructure },
    heat: 0,
    isDestroyed: false,
    isWithdrawn: false,
  } as IQuickGameUnit;
}

function game(units: {
  player: IQuickGameUnit[];
  opponent: IQuickGameUnit[];
}): IQuickGameInstance {
  return {
    id: 'quick-1',
    status: GameStatus.Completed,
    step: QuickGameStep.Results,
    playerForce: { name: 'Player', units: units.player },
    opponentForce: { name: 'OpFor', units: units.opponent },
    events: [],
    winner: 'draw',
    victoryReason: 'turn_limit',
    turn: 23,
    startedAt: '2026-12-16T00:00:00.000Z',
    endedAt: '2026-12-16T00:10:00.000Z',
    scenario: null,
    scenarioConfig: {},
  } as unknown as IQuickGameInstance;
}

type UnitPatch = Partial<IGameSession['currentState']['units'][string]>;

function withUnitState(
  session: IGameSession,
  patches: Record<string, UnitPatch>,
): IGameSession {
  const units = { ...session.currentState.units };
  for (const [id, patch] of Object.entries(patches)) {
    units[id] = { ...units[id], ...patch };
  }
  return { ...session, currentState: { ...session.currentState, units } };
}

function renderUnits(
  session: IGameSession | null,
  instance: IQuickGameInstance,
): void {
  render(
    <ResultsTabPanels
      activeTab="units"
      gameId={instance.id}
      scenario={null}
      events={[]}
      viewModel={deriveQuickGameResults(session, instance)}
      keyMoments={[]}
    />,
  );
}

function row(name: string): HTMLElement {
  const label = screen.getByText(name);
  const container = label.closest('div.border-b');
  if (!(container instanceof HTMLElement)) throw new Error(`no row ${name}`);
  return container;
}

function barValue(unitRow: HTMLElement, label: 'Armor' | 'Structure'): string {
  const caption = within(unitRow).getByText(label);
  return caption.nextElementSibling?.textContent ?? '';
}

/** Retreated Wolverine with front and rear damage; damaged opponent. */
function playedSession(recorded: boolean): IGameSession {
  const session = createGameSession(
    { mapRadius: 8, turnLimit: 23, victoryConditions: [], optionalRules: [] },
    [
      gameUnit('wolverine', GameSide.Player, recorded),
      gameUnit('enemy', GameSide.Opponent, recorded),
    ],
  );
  return withUnitState(session, {
    wolverine: {
      hasRetreated: true,
      armor: {
        ...RECORDED_ARMOR,
        center_torso: 5,
        center_torso_rear: 0,
        left_arm: 0,
      },
      structure: { ...RECORDED_STRUCTURE, left_arm: 4 },
    },
    enemy: {
      armor: { ...RECORDED_ARMOR, right_torso: 0, right_torso_rear: 2 },
    },
  });
}

describe('Quick Game Units tab condition', () => {
  const recordedGame = (): IQuickGameInstance =>
    game({
      player: [
        quickUnit(
          'wolverine',
          'Wolverine WVR-6R',
          DEMO_SHORT_KEY_ARMOR,
          DEMO_SHORT_KEY_STRUCTURE,
        ),
      ],
      opponent: [quickUnit('enemy', 'Enemy Mech', {}, {})],
    });

  it('shows a retreated unit as Retreated, not by its damage bucket', () => {
    renderUnits(playedSession(true), recordedGame());

    const wolverine = row('Wolverine WVR-6R');
    expect(within(wolverine).getByText('Retreated')).toBeInTheDocument();
    expect(within(wolverine).queryByText(/operational/i)).toBeNull();
  });

  it('measures armor against recorded opening maxima, rear included', () => {
    renderUnits(playedSession(true), recordedGame());

    // Armor total 166 (incl. 20 rear); lost 20 CT + 8 CT rear + 16 LA = 44.
    // Remaining 122/166 = 73%. Structure 91; lost 5 = 86/91 = 95%.
    const wolverine = row('Wolverine WVR-6R');
    expect(within(wolverine).getByText('73%')).toBeInTheDocument();
    expect(within(wolverine).getByText('95%')).toBeInTheDocument();
    expect(within(wolverine).queryByText('99%')).toBeNull();

    // Opponent wrapper maxima are empty; the opening still records them.
    // Lost 18 RT + 4 RT rear = 22; 144/166 = 87%.
    // Its structure is untouched, so only the Structure bar reads 100%.
    const enemy = row('Enemy Mech');
    expect(barValue(enemy, 'Armor')).toBe('87%');
    expect(barValue(enemy, 'Structure')).toBe('100%');
    expect(barValue(row('Wolverine WVR-6R'), 'Armor')).toBe('73%');
  });

  it('says unavailable instead of 100% when only demo short-key or empty wrapper maxima exist', () => {
    renderUnits(playedSession(false), recordedGame());

    for (const name of ['Wolverine WVR-6R', 'Enemy Mech']) {
      const unitRow = row(name);
      expect(
        within(unitRow).getByText(/armor and structure unavailable/i),
      ).toBeInTheDocument();
      expect(within(unitRow).queryByText(/%$/)).toBeNull();
    }
    expect(
      within(row('Wolverine WVR-6R')).getByText('Retreated'),
    ).toBeInTheDocument();
    expect(within(row('Enemy Mech')).getByText('Survived')).toBeInTheDocument();
  });

  it('keeps an explicit fallback to valid legacy wrapper maxima', () => {
    const legacy = game({
      player: [
        quickUnit('wolverine', 'Wolverine WVR-6R', RECORDED_ARMOR, {
          ...RECORDED_STRUCTURE,
        }),
      ],
      opponent: [],
    });

    renderUnits(playedSession(false), legacy);

    const wolverine = row('Wolverine WVR-6R');
    expect(within(wolverine).getByText('73%')).toBeInTheDocument();
    expect(within(wolverine).getByText('Retreated')).toBeInTheDocument();
  });

  it('treats a location with a maximum but no live value as unknown, not full', () => {
    const session = playedSession(true);
    const { left_leg: _missing, ...armorWithoutLeftLeg } =
      session.currentState.units.enemy.armor;
    renderUnits(
      withUnitState(session, { enemy: { armor: armorWithoutLeftLeg } }),
      recordedGame(),
    );

    expect(
      within(row('Enemy Mech')).getByText(/armor and structure unavailable/i),
    ).toBeInTheDocument();
  });

  it('distinguishes ejection and destruction from a damage bucket', () => {
    const session = withUnitState(playedSession(true), {
      wolverine: { hasRetreated: false, hasEjected: true },
      enemy: { destroyed: true },
    });
    renderUnits(session, recordedGame());

    const icon = (unit: HTMLElement, title: string) =>
      within(unit).getByTitle(title).querySelector('[data-icon-name]');
    expect(icon(row('Wolverine WVR-6R'), 'Ejected')).toHaveAttribute(
      'data-icon-name',
      'ejected',
    );
    const enemy = row('Enemy Mech');
    expect(icon(enemy, 'Destroyed')).toHaveAttribute(
      'data-icon-name',
      'destroyed',
    );
    expect(within(enemy).queryByText(/%$/)).toBeNull();
  });

  it('falls back to wrapper flags with no session', () => {
    const instance = recordedGame();
    renderUnits(null, instance);

    expect(
      within(row('Wolverine WVR-6R')).getByText('Survived'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/%$/)).toBeNull();
  });
});
