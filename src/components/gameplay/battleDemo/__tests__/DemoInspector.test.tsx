import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IMechToken } from '@/types/gameplay';

import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';

import { DemoInspector, DemoInspectorTab } from '../DemoInspector';
import {
  DEMO_IMPACT_PROGRESS,
  DemoImpact,
  type IDemoScenario,
  type IDemoStep,
  type IDemoUnit,
} from '../types';
import { demoPlayback, testClock } from './demoBoard.fixture';

function token(
  unitId: string,
  name: string,
  side: GameSide,
  isDestroyed = false,
): IMechToken {
  return {
    unitId,
    name,
    side,
    designation: `${unitId.toUpperCase()}-1`,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed,
    unitType: TokenUnitType.Mech,
  };
}

function unit(
  id: string,
  name: string,
  side: GameSide,
  armor: number,
  structure = 20,
  heat = 0,
): IDemoUnit {
  return {
    token: token(id, name, side, structure <= 0),
    armor,
    maxArmor: 100,
    structure,
    maxStructure: 20,
    heat,
    loadout: ['Pulse Lance', 'Arc Rack'],
  };
}

const fresh = [
  unit('a', 'Kestrel', GameSide.Player, 100),
  unit('b', 'Bramble', GameSide.Opponent, 100),
];

function shotStep(
  id: string,
  turn: number,
  weaponName: string,
  impact: DemoImpact,
  after: readonly IDemoUnit[],
): IDemoStep {
  return {
    id,
    turn,
    phase: GamePhase.WeaponAttack,
    title: `${weaponName} ${impact}`,
    description: 'Scripted shot.',
    durationMs: 1000,
    actorId: 'a',
    shot: {
      weaponName,
      impact,
      payload: {
        attackerId: 'a',
        targetId: 'b',
        weaponId: weaponName,
        roll: 8,
        toHitNumber: 7,
        hit: impact !== DemoImpact.Miss,
      },
    },
    before: fresh,
    after,
  };
}

const hitAfter = [fresh[0], unit('b', 'Bramble', GameSide.Opponent, 90, 20, 0)];

const scenario: IDemoScenario = {
  teamSize: 1,
  radius: 6,
  terrain: [],
  steps: [
    {
      id: 'move',
      turn: 1,
      phase: GamePhase.Movement,
      title: 'Kestrel advances',
      description: 'Scripted move.',
      durationMs: 1000,
      actorId: 'a',
      move: {
        mode: MovementType.Jump,
        path: [
          { q: 0, r: 0 },
          { q: 1, r: 0 },
        ],
      },
      before: fresh,
      after: fresh,
    },
    shotStep('hit', 1, 'Pulse Lance', DemoImpact.Armor, hitAfter),
    shotStep('miss', 2, 'Arc Rack', DemoImpact.Miss, fresh),
    shotStep('core', 2, 'Pulse Lance', DemoImpact.Engine, [
      fresh[0],
      unit('b', 'Bramble', GameSide.Opponent, 0, 0, 12),
    ]),
  ],
};

const playback = (index: number, clock = testClock(), playStep = jest.fn()) =>
  demoPlayback({ index, clock, playStep });

describe('DemoInspector', () => {
  it('keeps the turn and effect picker together and gives each list its own scroll cue', () => {
    const props = { scenario, selectedId: null, onSelect: jest.fn() };
    const { rerender } = render(
      <DemoInspector {...props} playback={playback(0)} />,
    );
    const toolbar = screen.getByRole('tablist').parentElement!;
    expect(within(toolbar).getByText('Turn 1')).toBeInTheDocument();
    expect(
      within(toolbar).getByRole('combobox', { name: 'Jump to Effect' }),
    ).toBeVisible();
    rerender(<DemoInspector {...props} playback={playback(2)} />);
    expect(within(toolbar).getByText('Turn 2')).toBeInTheDocument();
    for (const [name, selector] of [
      ['Timeline', '[data-step-index]'],
      ['Units', '[data-unit-id]'],
    ] as const) {
      fireEvent.click(screen.getByRole('tab', { name }));
      const panel = screen.getByRole('tabpanel', { name });
      expect(
        panel.querySelector(
          '[data-wheel-rim] + [data-battle-scroll] ' + selector,
        ),
      ).toBeInTheDocument();
    }
  });

  it('opens directly at the roster on first mount from a compact board selection', () => {
    render(
      <DemoInspector
        scenario={scenario}
        playback={playback(1)}
        selectedId="b"
        onSelect={jest.fn()}
        initialTab={DemoInspectorTab.Units}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Units' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { selected: true })).toHaveClass(
      'text-tactical-text-strong',
      'border-b-2',
    );
    expect(screen.getByRole('tab', { selected: false })).not.toHaveClass(
      'border-b-2',
    );
    expect(
      screen
        .getByRole('tabpanel', { name: 'Units' })
        .querySelector('[data-unit-id="b"]'),
    ).toHaveAttribute('aria-pressed', 'true');
  });
  it('opens on a turn-grouped timeline whose rows replay only their own step', () => {
    const play = playback(1);
    render(
      <DemoInspector
        scenario={scenario}
        playback={play}
        selectedId={null}
        onSelect={jest.fn()}
      />,
    );

    expect(screen.getByRole('tab', { name: 'Timeline' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const turnTwo = screen.getByRole('group', { name: 'Turn 2' });
    expect(within(turnTwo).getAllByRole('button')).toHaveLength(2);

    const active = screen.getByRole('button', { name: /Pulse Lance armor/ });
    expect(active).toHaveAttribute('aria-current', 'step');
    expect(active).toHaveClass('border-l-tactical-text-strong');
    expect(active).not.toHaveClass('bg-tactical-primary/15');

    fireEvent.click(screen.getByRole('button', { name: /Arc Rack miss/ }));
    expect(play.playStep).toHaveBeenCalledTimes(1);
    expect(play.playStep).toHaveBeenCalledWith(2);
  });

  it('lists every distinct effect cue and replays the same choice twice', () => {
    const play = playback(0);
    render(
      <DemoInspector
        scenario={scenario}
        playback={play}
        selectedId={null}
        onSelect={jest.fn()}
      />,
    );
    const picker = screen.getByRole('combobox', { name: 'Jump to Effect' });
    const labels = within(picker)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Pulse Lance · Hit',
        'Arc Rack · Miss',
        'Pulse Lance · Center torso destroyed',
        'Jump',
      ]),
    );

    fireEvent.change(picker, { target: { value: 'core' } });
    fireEvent.change(picker, { target: { value: 'core' } });
    expect(play.playStep).toHaveBeenNthCalledWith(1, 3);
    expect(play.playStep).toHaveBeenNthCalledWith(2, 3);
    expect(picker).toHaveValue('');
  });

  it('shows both teams before the result and the damaged state after it', () => {
    const clock = testClock(0.1);
    const onSelect = jest.fn();
    render(
      <DemoInspector
        scenario={scenario}
        playback={playback(1, clock)}
        selectedId={null}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Units' }));

    expect(screen.getByRole('group', { name: 'Allied' })).toBeInTheDocument();
    const enemy = screen.getByRole('button', { name: /Bramble/ });
    expect(enemy).toHaveTextContent('100/100');

    clock.set(DEMO_IMPACT_PROGRESS);
    expect(enemy).toHaveTextContent('90/100');

    fireEvent.click(enemy);
    expect(onSelect).toHaveBeenCalledWith('b');
  });

  it('re-renders on the result crossing only, not on every clock tick', () => {
    const clock = testClock(0);
    const onRender = jest.fn();
    render(
      <React.Profiler id="inspector" onRender={onRender}>
        <DemoInspector
          scenario={scenario}
          playback={playback(1, clock)}
          selectedId={null}
          onSelect={jest.fn()}
        />
      </React.Profiler>,
    );
    const mounted = onRender.mock.calls.length;

    clock.set(0.1);
    clock.set(0.3);
    expect(onRender).toHaveBeenCalledTimes(mounted);

    clock.set(0.5);
    clock.set(0.9);
    expect(onRender).toHaveBeenCalledTimes(mounted + 1);
  });

  it('surfaces a unit picked on the map', () => {
    const props = {
      scenario,
      playback: playback(0),
      onSelect: jest.fn(),
    };
    const { rerender } = render(<DemoInspector {...props} selectedId={null} />);
    rerender(<DemoInspector {...props} selectedId="b" />);

    expect(screen.getByRole('tab', { name: 'Units' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('button', { name: /Bramble/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('moves between tabs with the arrow keys', () => {
    render(
      <DemoInspector
        scenario={scenario}
        playback={playback(0)}
        selectedId={null}
        onSelect={jest.fn()}
      />,
    );
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Timeline' }), {
      key: 'ArrowRight',
    });
    const units = screen.getByRole('tab', { name: 'Units' });
    expect(units).toHaveAttribute('aria-selected', 'true');
    expect(units).toHaveFocus();
  });
});
