import { render, screen } from '@testing-library/react';
import React from 'react';

import { HEX_SIZE } from '@/constants/hexMap';
import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  type IUnitToken,
} from '@/types/gameplay';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import { hexToPixel } from '../../HexMapDisplay/renderHelpers';
import { LAST_WAYPOINT_RADIUS } from '../../overlays/waypointBadge';
import {
  movementTraceGait,
  previewBackwardLegs,
  visibleMovementTraces,
  type IMovementTrace,
} from '../movementTraceModel';
import { MovementTraces } from '../MovementTraces';

const from = { q: 0, r: 1 },
  bend = { q: 1, r: 0 },
  to = { q: 2, r: 0 };
const tokens = [
  { unitId: 'one', side: GameSide.Player, isSelected: true },
  { unitId: 'two', side: GameSide.Opponent },
  { unitId: 'three', side: GameSide.Player },
] as IUnitToken[];
const state = {
  turn: 2,
  phase: GamePhase.Movement,
  sequencedTurns: true as const,
};
const move = (index: number, id: string, mode: MovementType) =>
  createMovementDeclaredEvent(
    'game',
    index,
    2,
    id,
    from,
    to,
    Facing.North,
    mode,
    2,
    2,
    [from, bend, to],
  );
const trace = (over: Partial<IMovementTrace>): IMovementTrace => ({
  id: 'u',
  friendly: true,
  path: [from, bend, to],
  jumping: false,
  ...over,
});
const arrow = (t: IMovementTrace, reducedMotion = false) => {
  render(
    <svg>
      <MovementTraces traces={[t]} reducedMotion={reducedMotion} />
    </svg>,
  );
  return screen.getByTestId('movement-arrow');
};

describe('movement trace commitment and mode', () => {
  it('treats a declaration as pending until its lock event, and carries the declared mode', () => {
    const traces = visibleMovementTraces(
      state,
      [
        move(1, 'one', MovementType.Run),
        createMovementLockedEvent('game', 2, 2, 'one'),
        move(3, 'two', MovementType.Walk),
        move(4, 'three', MovementType.Jump),
      ],
      tokens,
      GameSide.Player,
    );
    expect(traces.map((t) => [t.id, t.draft, t.mode, t.jumping])).toEqual([
      ['one', false, MovementType.Run, false],
      ['two', true, MovementType.Walk, false],
      ['three', true, MovementType.Jump, true],
    ]);
  });

  it('returns a locked trace to pending when the unit redeclares after its lock', () => {
    const traces = visibleMovementTraces(
      state,
      [
        move(1, 'one', MovementType.Walk),
        createMovementLockedEvent('game', 2, 2, 'one'),
        move(3, 'one', MovementType.Run),
      ],
      tokens,
      GameSide.Player,
    );
    expect(traces[0]).toMatchObject({ draft: true, mode: MovementType.Run });
  });

  it('ignores a lock from another turn', () => {
    const traces = visibleMovementTraces(
      state,
      [
        createMovementLockedEvent('game', 1, 1, 'one'),
        move(2, 'one', MovementType.Walk),
      ],
      tokens,
      GameSide.Player,
    );
    expect(traces[0].draft).toBe(true);
  });

  it('marks a preview with the chosen mode, or leaves it undecided', () => {
    const chosen = visibleMovementTraces(
      state,
      [],
      tokens,
      GameSide.Player,
      [from, to],
      MovementType.Jump,
    );
    expect(chosen[0]).toMatchObject({
      draft: true,
      mode: MovementType.Jump,
      jumping: true,
    });
    const open = visibleMovementTraces(state, [], tokens, GameSide.Player, [
      from,
      to,
    ]);
    expect(open[0].draft).toBe(true);
    expect(open[0].mode).toBeUndefined();
    expect(movementTraceGait(open[0])).toBe('undecided');
  });

  it('groups run-family modes and keeps legacy jumping traces as jumps', () => {
    expect(movementTraceGait(trace({ mode: MovementType.Walk }))).toBe('walk');
    for (const mode of [
      MovementType.Run,
      MovementType.Sprint,
      MovementType.Evade,
    ])
      expect(movementTraceGait(trace({ mode }))).toBe('run');
    expect(movementTraceGait(trace({ jumping: true }))).toBe('jump');
    expect(movementTraceGait(trace({}))).toBe('undecided');
  });
});

describe('movement arrow rendering', () => {
  it.each(hexNeighbors(from))(
    'meets the draft marker at $q,$r and leaves room for a locked miniature',
    (end) => {
      const path = [from, end];
      const { getAllByTestId } = render(
        <svg>
          <MovementTraces
            traces={[
              trace({ id: 'preview', path, draft: true }),
              trace({ path }),
            ]}
          />
        </svg>,
      );
      const [pending, locked] = getAllByTestId('movement-arrow');
      const distance = (element: HTMLElement) => {
        const last = element
          .querySelector('polyline')!
          .getAttribute('points')!
          .split(' ')
          .at(-1)!;
        const [x, y] = last.split(',').map(Number);
        const marker = hexToPixel(end);
        return Math.hypot(x - marker.x, y - marker.y);
      };
      expect(distance(pending)).toBeGreaterThan(LAST_WAYPOINT_RADIUS);
      expect(distance(pending)).toBeLessThanOrEqual(LAST_WAYPOINT_RADIUS + 6);
      expect(distance(locked)).toBeGreaterThan(HEX_SIZE * 0.7);
      expect(
        Number(pending.querySelector('[data-end-marker]')!.getAttribute('r')),
      ).toBeCloseTo(distance(pending), 1);
    },
  );

  it('draws one chevron per mark for a walk and a doubled chevron for a run', () => {
    const walk = arrow(trace({ mode: MovementType.Walk }));
    expect(walk).toHaveAttribute('data-mode', 'walk');
    const walkMarks = walk.querySelectorAll('[data-gait-mark]');
    expect(walkMarks.length).toBeGreaterThan(0);
    walkMarks.forEach((m) =>
      expect(m.querySelectorAll('[data-chevron]')).toHaveLength(1),
    );
    document.body.innerHTML = '';
    const run = arrow(trace({ mode: MovementType.Run }));
    expect(run).toHaveAttribute('data-mode', 'run');
    const runMarks = run.querySelectorAll('[data-gait-mark]');
    expect(runMarks.length).toBe(walkMarks.length);
    runMarks.forEach((m) =>
      expect(m.querySelectorAll('[data-chevron]')).toHaveLength(2),
    );
  });

  it('gives a jump an arc and no ground chevrons, and an undecided route neither', () => {
    const jump = arrow(trace({ mode: MovementType.Jump, jumping: true }));
    expect(jump).toHaveAttribute('data-mode', 'jump');
    expect(jump.querySelector('[data-jump-arc]')).toBeTruthy();
    expect(jump.querySelector('[data-chevron]')).toBeNull();
    document.body.innerHTML = '';
    const open = arrow(trace({ draft: true }));
    expect(open).toHaveAttribute('data-mode', 'undecided');
    expect(open.querySelector('[data-chevron]')).toBeNull();
    expect(open.querySelector('[data-jump-arc]')).toBeNull();
  });

  it('animates pending flow forward and holds committed routes steady with a solid end marker', () => {
    const pending = arrow(trace({ mode: MovementType.Walk, draft: true }));
    expect(pending).toHaveAttribute('data-state', 'pending');
    expect(pending).toHaveAttribute('data-motion', 'flow');
    // Each leg's dashes slide towards its end by one period, 2 + 14.
    const flow = document.querySelector<SVGElement>('[data-flow] .flow');
    expect(flow!.style.getPropertyValue('--flow-period')).toBe('16px');
    expect(pending.querySelector('[data-end-marker]')).toHaveAttribute(
      'data-end-marker',
      'open',
    );
    document.body.innerHTML = '';
    const locked = arrow(trace({ mode: MovementType.Walk, draft: false }));
    expect(locked).toHaveAttribute('data-state', 'locked');
    expect(locked).toHaveAttribute('data-motion', 'static');
    expect(document.querySelector('[data-flow]')).toBeNull();
    expect(locked.querySelector('[data-end-marker]')).toHaveAttribute(
      'data-end-marker',
      'solid',
    );
  });

  it('runs walk and run flow at different rhythms', () => {
    const dash = (mode: MovementType) => {
      document.body.innerHTML = '';
      arrow(trace({ mode, draft: true }));
      return document
        .querySelector('[data-flow]')!
        .getAttribute('stroke-dasharray');
    };
    expect(dash(MovementType.Walk)).not.toEqual(dash(MovementType.Run));
  });

  it('replaces pending flow with a static pattern under reduced motion', () => {
    const pending = arrow(trace({ mode: MovementType.Run, draft: true }), true);
    expect(pending).toHaveAttribute('data-state', 'pending');
    expect(pending).toHaveAttribute('data-motion', 'static');
    expect(document.querySelector('[data-flow]')).toBeNull();
    expect(pending.querySelector('[stroke-dasharray]')).toBeTruthy();
    expect(pending.querySelectorAll('[data-chevron]').length).toBeGreaterThan(
      0,
    );
  });

  it('keeps a clear end marker on a single-hex move and survives coincident points', () => {
    const single = arrow(trace({ path: [from, bend], mode: MovementType.Run }));
    expect(single).toHaveAttribute('data-from', '0,1');
    expect(single).toHaveAttribute('data-to', '1,0');
    expect(single.querySelector('[data-arrow-tip]')).toBeTruthy();
    expect(single.querySelector('[data-end-marker]')).toBeTruthy();
    expect(single.querySelectorAll('[data-gait-mark]').length).toBeGreaterThan(
      0,
    );
    document.body.innerHTML = '';
    const doubled = arrow(
      trace({
        path: [from, from, bend, bend, to, to],
        mode: MovementType.Walk,
      }),
    );
    expect(doubled.querySelector('[data-arrow-tip]')).toBeTruthy();
    for (const el of doubled.querySelectorAll('polyline,path,circle')) {
      for (const attr of ['points', 'd', 'cx', 'cy', 'transform']) {
        expect(el.getAttribute(attr) ?? '').not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it('badges a short locked route with a lock beside its shaft, never a pending one', () => {
    const locked = arrow(
      trace({ path: [from, bend], mode: MovementType.Walk }),
    );
    const badge = locked.querySelector('[data-lock-marker]');
    expect(badge).toBeTruthy();
    expect(badge?.closest('[pointer-events="none"]')).toBeTruthy();
    const [, bx, by] =
      /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
        badge?.getAttribute('transform') ?? '',
      ) ?? [];
    const at = { x: Number(bx), y: Number(by) };
    // Beside the shaft, clear of a miniature base at either end (~0.76 hex).
    for (const c of [hexToPixel(from), hexToPixel(bend)]) {
      expect(Math.hypot(at.x - c.x, at.y - c.y)).toBeGreaterThan(
        HEX_SIZE * 0.76 + 8,
      );
    }
    document.body.innerHTML = '';
    const still = arrow(
      trace({ path: [from, bend], mode: MovementType.Walk, draft: true }),
      true,
    );
    expect(still.querySelector('[data-lock-marker]')).toBeNull();
  });

  it('renders identical markup for the same trace across re-renders', () => {
    const t = trace({ mode: MovementType.Walk, draft: true });
    const { container, rerender } = render(
      <svg>
        <MovementTraces traces={[t]} reducedMotion={false} />
      </svg>,
    );
    const first = container.innerHTML;
    rerender(
      <svg>
        <MovementTraces traces={[{ ...t }]} reducedMotion={false} />
      </svg>,
    );
    expect(container.innerHTML).toBe(first);
  });
});

describe('the legs a move takes backwards', () => {
  const declared = (gears: {
    backward?: true;
    backwardHexes?: readonly number[];
  }) => {
    const event = move(1, 'one', MovementType.Walk);
    return visibleMovementTraces(
      state,
      [{ ...event, payload: { ...event.payload, ...gears } }],
      tokens,
      GameSide.Player,
    )[0];
  };

  it('are read from a declared move, all of it or the listed hexes', () => {
    expect(declared({}).backwardLegs).toBeUndefined();
    expect(declared({ backward: true }).backwardLegs).toEqual([1, 2]);
    expect(declared({ backwardHexes: [2] }).backwardLegs).toEqual([2]);
  });

  it('are read from a preview: the placed legs, then the hovered hexes', () => {
    const preview = [from, bend, to];
    expect(
      previewBackwardLegs([{ path: [bend], backward: true }], preview, false),
    ).toEqual([1]);
    expect(previewBackwardLegs([{ path: [bend] }], preview, true)).toEqual([2]);
    expect(previewBackwardLegs([], preview, true)).toEqual([1, 2]);
    expect(
      visibleMovementTraces(
        state,
        [],
        tokens,
        GameSide.Player,
        preview,
        MovementType.Walk,
        undefined,
        [2],
      )[0].backwardLegs,
    ).toEqual([2]);
  });

  it.each(hexNeighbors(from))(
    'end beside the marker of the facing at $q,$r once the move is made',
    (end) => {
      const ends = (over: Partial<IMovementTrace>) => {
        document.body.innerHTML = '';
        const [x, y] = arrow(trace({ path: [from, end], ...over }))
          .querySelector('polyline')!
          .getAttribute('points')!
          .split(' ')
          .at(-1)!
          .split(',')
          .map(Number);
        const a = hexToPixel(from);
        const b = hexToPixel(end);
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        return {
          aside:
            Math.abs((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) /
            length,
          fromCentre: Math.hypot(x - b.x, y - b.y),
        };
      };
      const back = ends({ backwardLegs: [1] });
      expect(back.aside).toBeGreaterThan(HEX_SIZE * 0.45);
      expect(back.fromCentre).toBeCloseTo(ends({}).fromCentre, 1);
      expect(ends({}).aside).toBeCloseTo(0, 1);
      expect(ends({ backwardLegs: [1], draft: true }).aside).toBeCloseTo(0, 1);
    },
  );

  it('are dashed and carry the backwards icon, the others not', () => {
    const drawn = arrow(trace({ mode: MovementType.Walk, backwardLegs: [2] }));
    const legs = drawn.querySelectorAll('[data-leg]');
    expect(
      Array.from(legs, (leg) => [
        leg.getAttribute('data-leg'),
        leg.hasAttribute('stroke-dasharray'),
      ]),
    ).toEqual([
      ['forward', false],
      ['backward', true],
    ]);
    expect(drawn.querySelectorAll('[data-icon-name="backwards"]')).toHaveLength(
      1,
    );
    expect(drawn).toHaveAccessibleName(/backwards in part/);
    document.body.innerHTML = '';
    const whole = arrow(
      trace({ mode: MovementType.Walk, backwardLegs: [1, 2] }),
    );
    expect(whole.querySelectorAll('[data-icon-name="backwards"]')).toHaveLength(
      2,
    );
    // The price of a drafted route names one walked backwards throughout.
    document.body.innerHTML = '';
    const draft = arrow(
      trace({ mode: MovementType.Walk, backwardLegs: [1, 2], draft: true }),
    );
    expect(draft.querySelector('[data-icon-name="backwards"]')).toBeNull();
    document.body.innerHTML = '';
    expect(
      arrow(trace({ mode: MovementType.Walk })).querySelector(
        '[data-icon-name="backwards"]',
      ),
    ).toBeNull();
  });
});
