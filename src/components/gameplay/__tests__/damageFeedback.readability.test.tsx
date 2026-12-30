import { act, render } from '@testing-library/react';
import React from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import { CritHitOverlay } from '@/components/gameplay/CritHitOverlay';
import {
  DamageFloater,
  ComputerDamageContext,
  DamagePlayheadContext,
} from '@/components/gameplay/DamageFloater';
import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { UnitTokenForType } from '@/components/gameplay/UnitToken/UnitTokenForType';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(),
}));

const mockReducedMotion = usePrefersReducedMotion as jest.MockedFunction<
  typeof usePrefersReducedMotion
>;

function inSvg(ui: React.ReactElement) {
  return render(<svg>{ui}</svg>).container;
}

describe('damageLocationShortLabel', () => {
  it.each([
    ['center_torso', 'CT'],
    ['centerTorso', 'CT'],
    ['CT', 'CT'],
    ['left_arm', 'LA'],
    ['head', 'HD'],
    ['center_torso_rear', 'CTR'],
    ['LTR', 'LTR'],
    ['front_left_leg', 'FLL'],
    ['center_leg', 'CL'],
    ['Center Leg', 'CL'],
    ['CL', 'CL'],
  ])('labels %s as %s', (location, label) => {
    expect(damageLocationShortLabel(location)).toBe(label);
  });

  it('leaves non-mech locations unlabelled instead of guessing CT', () => {
    expect(damageLocationShortLabel('turret')).toBeNull();
    expect(damageLocationShortLabel('nose')).toBeNull();
    expect(damageLocationShortLabel('center_leg_rear')).toBeNull();
    expect(damageLocationShortLabel(undefined)).toBeNull();
  });
});

describe('damage floater readability', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReducedMotion.mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    [undefined, '-5 CT'],
    ['visible', '-5 CT'],
    ['lastKnown', null],
    ['hidden', null],
  ] as const)(
    'a %s mech token floats %s for damage it takes',
    (fogStatus, text) => {
      const token = {
        unitId: 'enemy-1',
        name: 'Enemy',
        side: GameSide.Opponent,
        position: { q: 2, r: 0 },
        lastKnownPosition: { q: 1, r: 0 },
        facing: Facing.North,
        isSelected: false,
        isValidTarget: false,
        isDestroyed: false,
        designation: 'ENM-1',
        unitType: TokenUnitType.Mech,
        fogStatus,
      } as IUnitToken;
      const events = [
        {
          id: 'fall-1',
          gameId: 'game',
          sequence: 1,
          timestamp: '2026-12-09T00:00:01.000Z',
          type: GameEventType.DamageApplied,
          turn: 1,
          phase: GamePhase.Movement,
          payload: { unitId: 'enemy-1', location: 'center_torso', damage: 5 },
        },
      ] as unknown as IGameEvent[];
      const container = inSvg(
        <UnitTokenForType token={token} onClick={jest.fn()} events={events} />,
      );
      act(() => {
        jest.advanceTimersByTime(0);
      });
      const entry = container.querySelector(
        '[data-testid="damage-floater-entry"]',
      );
      expect(entry?.textContent ?? null).toBe(text);
    },
  );

  it('shows one total per unit across armor and structure for simultaneous computer hits', () => {
    const entries = [
      { id: 'a', amount: 5, location: 'LA' },
      { id: 'b', amount: 3, variant: 'structure' as const, location: 'CT' },
      { id: 'c', amount: 4, location: 'CT' },
      { id: 'd', amount: 2, variant: 'structure' as const, location: 'CT' },
    ];
    const container = inSvg(
      <ComputerDamageContext.Provider value>
        <DamageFloater entries={entries} />
      </ComputerDamageContext.Provider>,
    );
    act(() => {
      jest.advanceTimersByTime(100);
    });
    const labels = container.querySelectorAll('text');
    expect(Array.from(labels, (node) => node.textContent)).toEqual(['-14']);
    expect(labels[0]).toHaveAttribute('fill', '#ffb454');
    act(() => {
      jest.advanceTimersByTime(1300);
    });
    expect(container.querySelector('text')).toBeNull();
  });

  it('combines active computer hits across renders and removes only undone hits', () => {
    const hits = [
      { id: 'a', amount: 5, location: 'CT' },
      { id: 'b', amount: 8, location: 'CT' },
    ];
    const view = (n: number) => (
      <svg>
        <ComputerDamageContext.Provider value>
          <DamageFloater entries={hits.slice(0, n)} />
        </ComputerDamageContext.Provider>
      </svg>
    );
    const { container, rerender } = render(view(1));
    act(() => {
      jest.advanceTimersByTime(100);
    });
    rerender(view(2));
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(container.textContent).toBe('-13 CT');
    rerender(view(1));
    expect(container.textContent).toBe('-5 CT');
    // Visiting the same event again gets its own full dwell.
    rerender(view(2));
    act(() => {
      jest.advanceTimersByTime(1150);
    });
    expect(container.textContent).toBe('-8 CT');
    act(() => {
      jest.advanceTimersByTime(50);
    });
    expect(container.textContent).toBe('');
  });

  it('shows how much and where, rising and fading', () => {
    const container = inSvg(
      <DamageFloater entries={[{ id: 'd1', amount: 5, location: 'CT' }]} />,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const entry = container.querySelector(
      '[data-testid="damage-floater-entry"]',
    );
    expect(entry).toHaveTextContent('-5 CT');
    expect(entry).toHaveAttribute('data-location', 'CT');
    expect(entry?.querySelectorAll('animate')).toHaveLength(2);
  });

  it('keeps the bare number when there is no mech location', () => {
    const container = inSvg(
      <DamageFloater entries={[{ id: 'd1', amount: 7 }]} />,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    expect(
      container.querySelector('[data-testid="damage-floater-entry"] text')
        ?.textContent,
    ).toBe('-7');
  });

  it('under reduced motion shows the number statically for its dwell', () => {
    mockReducedMotion.mockReturnValue(true);
    const container = inSvg(
      <DamageFloater entries={[{ id: 'd1', amount: 5, location: 'RA' }]} />,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const entry = container.querySelector(
      '[data-testid="damage-floater-entry"]',
    );
    expect(entry).toHaveTextContent('-5 RA');
    expect(entry).toHaveAttribute('data-reduced-motion', 'true');
    expect(entry?.querySelectorAll('animate')).toHaveLength(0);

    act(() => {
      jest.advanceTimersByTime(1200);
    });
    expect(
      container.querySelector('[data-testid="damage-floater-entry"]'),
    ).toBeNull();
  });
});

describe('crit burst under reduced motion', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('animates expanding rings when motion is allowed', () => {
    mockReducedMotion.mockReturnValue(false);
    const container = inSvg(<CritHitOverlay critCount={1} />);
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const burst = container.querySelector('[data-testid="crit-hit-burst"]');
    expect(burst?.querySelectorAll('circle')).toHaveLength(2);
    expect(burst?.querySelectorAll('animate').length).toBeGreaterThan(0);
  });

  it('shows only the static warning glyph under reduced motion', () => {
    mockReducedMotion.mockReturnValue(true);
    const container = inSvg(<CritHitOverlay critCount={1} />);
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const burst = container.querySelector('[data-testid="crit-hit-burst"]');
    expect(burst?.querySelectorAll('circle')).toHaveLength(0);
    expect(burst?.querySelectorAll('animate')).toHaveLength(0);
    expect(
      burst?.querySelector('[data-testid="crit-hit-glyph"]'),
    ).toHaveTextContent('⚠');
  });
});

it('starts below a tabletop unit, clear of the name tag above it', () => {
  jest.useFakeTimers();
  const entries = [{ id: 'hit', amount: 20, location: 'CTR' }];
  const { container, rerender } = render(
    <svg>
      <DamageFloater entries={entries} nameTagAbove />
    </svg>,
  );
  act(() => void jest.advanceTimersByTime(1));
  const y = () => Number(container.querySelector('text')!.getAttribute('y'));
  expect(y()).toBeGreaterThan(30);
  rerender(
    <svg>
      <DamageFloater entries={entries} />
    </svg>,
  );
  expect(y()).toBe(-30);
  jest.useRealTimers();
});

describe('damage numbers across hits', () => {
  const hit = (id: string, amount: number) => ({ id, amount });
  const [first, second, third] = [hit('a', 5), hit('b', 20), hit('c', 2)];
  const ui = (entries: (typeof first)[], playhead: string | null = null) => (
    <svg>
      <DamagePlayheadContext.Provider value={playhead}>
        <DamageFloater entries={entries} />
      </DamagePlayheadContext.Provider>
    </svg>
  );
  const shown = (c: HTMLElement) =>
    Array.from(c.querySelectorAll('text'), (text) => text.textContent);
  const run = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

  beforeEach(() => {
    jest.useFakeTimers();
    mockReducedMotion.mockReturnValue(true);
  });
  afterEach(() => jest.useRealTimers());

  it('stacks numbers that land together on separate lines', () => {
    const { container } = render(ui([first, second, third]));
    run(100);
    const lines = Array.from(container.querySelectorAll('text'), (text) =>
      Number(text.getAttribute('y')),
    ).sort((a, b) => a - b);
    expect(lines).toHaveLength(3);
    expect(lines[1] - lines[0]).toBeGreaterThanOrEqual(14);
    expect(lines[2] - lines[1]).toBeGreaterThanOrEqual(14);
  });

  it('still removes a number when another hit lands before it fades', () => {
    const { container, rerender } = render(ui([first]));
    run(600);
    rerender(ui([first, second]));
    run(700);
    expect(shown(container)).toEqual(['-20']);
    run(600);
    expect(shown(container)).toEqual([]);
  });

  it('shows only the hit at the playhead when a replay jumps', () => {
    const { container, rerender } = render(ui([first, second], 'not-a-hit'));
    run(200);
    expect(shown(container)).toEqual([]);
    rerender(ui([first, second, third], 'c'));
    run(200);
    expect(shown(container)).toEqual(['-2']);
  });

  it('shows a hit again after rewinding, and drops the ones undone', () => {
    const { container, rerender } = render(ui([first, second], 'b'));
    run(10);
    expect(shown(container)).toEqual(['-20']);
    rerender(ui([first], 'a'));
    run(10);
    expect(shown(container)).toEqual(['-5']);
    run(1300);
    rerender(ui([first, second], 'b'));
    run(10);
    expect(shown(container)).toEqual(['-20']);
  });
});

describe('crit bursts across hits', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const burst = (critCount: number) => (
    <svg>
      <CritHitOverlay critCount={critCount} />
    </svg>
  );
  const tick = (ms: number) => act(() => jest.advanceTimersByTime(ms));

  it('still removes a burst when another crit lands before it fades', () => {
    const { rerender, queryAllByTestId } = render(burst(1));
    tick(10);
    rerender(burst(2));
    tick(2000);
    expect(queryAllByTestId('crit-hit-burst')).toHaveLength(0);
  });

  it('keeps a queued burst when another crit lands before it starts', () => {
    const { rerender, queryAllByTestId } = render(burst(2));
    tick(10);
    rerender(burst(3));
    tick(200);
    expect(queryAllByTestId('crit-hit-burst')).toHaveLength(3);
    tick(2000);
    expect(queryAllByTestId('crit-hit-burst')).toHaveLength(0);
  });
});
