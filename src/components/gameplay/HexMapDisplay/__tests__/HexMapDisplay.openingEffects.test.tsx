/**
 * Opening a battle shows its outcome, not its past. What was in the log when
 * the map first drew it has played; what arrives later still plays.
 */
import { fireEvent } from '@testing-library/react';
import { StrictMode } from 'react';

import {
  ComputerDamageContext,
  DamagePlayheadContext,
} from '@/components/gameplay/DamageFloater';
import { REDUCED_MOTION_QUERY } from '@/hooks/useReducedMotion';
import { TokenUnitType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import * as H from './HexMapDisplay.movementAnimation.test-helpers';

const {
  GameEventType,
  GamePhase,
  GameSide,
  HexMapDisplay,
  act,
  makeEvent,
  makeToken,
  render,
  screen,
  useAnimationQueue,
} = H;
type IGameEvent = H.IGameEvent;

const attacker = makeToken({ unitId: 'attacker' });
const target = makeToken({
  unitId: 'target',
  side: GameSide.Opponent,
  position: { q: 1, r: 0 },
});

/** One volley with every one-shot effect on the target, ids `<type>-<n>`. */
function volley(first: number): readonly IGameEvent[] {
  return [
    makeEvent(
      GameEventType.AttackResolved,
      {
        attackerId: 'attacker',
        targetId: 'target',
        weaponId: 'medium-laser',
        roll: 9,
        toHitNumber: 7,
        hit: true,
      },
      first,
    ),
    makeEvent(
      GameEventType.DamageApplied,
      {
        unitId: 'target',
        location: 'left_arm',
        damage: 12,
        armorRemaining: 3,
        structureRemaining: 5,
        locationDestroyed: false,
      },
      first + 1,
    ),
    makeEvent(
      GameEventType.CriticalHitResolved,
      {
        unitId: 'target',
        location: 'left_arm',
        slotIndex: 1,
        componentType: 'weapon',
        componentName: 'Medium Laser',
        effect: 'destroyed',
        destroyed: true,
      },
      first + 2,
    ),
    makeEvent(
      GameEventType.PilotHit,
      {
        unitId: 'target',
        wounds: 1,
        totalWounds: 1,
        source: 'head_hit',
        consciousnessCheckRequired: false,
      },
      first + 3,
    ),
  ];
}
const created = makeEvent(
  GameEventType.GameStarted,
  { firstSide: GameSide.Player },
  0,
);
const destroyed = makeEvent(
  GameEventType.UnitDestroyed,
  { unitId: 'target', cause: 'damage', killerUnitId: 'attacker' },
  50,
);
const smoke = makeEvent(
  GameEventType.LocationDestroyed,
  { unitId: 'target', location: 'left_arm' },
  40,
);

interface IFrame {
  readonly mapId?: string;
  readonly playhead?: string | null;
}

function frame(events: readonly IGameEvent[], options: IFrame = {}) {
  return (
    <DamagePlayheadContext.Provider value={options.playhead ?? null}>
      <HexMapDisplay
        mapId={options.mapId ?? 'battle'}
        size={hexagonOf(1)}
        tokens={[attacker, target]}
        events={events}
        selectedHex={null}
      />
    </DamagePlayheadContext.Provider>
  );
}

function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

const ONE_SHOT = {
  attack: '[data-testid^="attack-effect-event-"]',
  number: '[data-testid="damage-floater-entry"]',
  flash: '[data-testid^="hit-location-flash-"]',
  crit: '[data-testid="crit-hit-burst"]',
  pilot: '[data-testid="pilot-wound-pulse"]',
  debris: '[data-testid="debris-cloud-burst"]',
  shake: '[data-screen-shake-active]',
} as const;

function playing(): readonly string[] {
  return Object.entries(ONE_SHOT)
    .filter(([, selector]) => document.querySelector(selector))
    .map(([name]) => name);
}

/** Every one-shot effect that shows at some moment of the next 2 seconds. */
function playedSoon(): readonly string[] {
  const seen = new Set(playing());
  for (let ms = 0; ms < 2000; ms += 20) {
    advance(20);
    playing().forEach((name) => seen.add(name));
  }
  return Array.from(seen).sort();
}

const VOLLEY_EFFECTS = ['attack', 'crit', 'flash', 'number', 'pilot', 'shake'];
// Nobody alive sits in a wreck, so it shows no wound.
const DESTROYED_EFFECTS = [
  ...VOLLEY_EFFECTS.filter((e) => e !== 'pilot'),
  'debris',
].sort();

function setReducedMotion(matches: boolean): void {
  jest.mocked(window.matchMedia).mockImplementation(
    (query: string) =>
      ({
        matches: query === REDUCED_MOTION_QUERY && matches,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

describe('effects when a battle opens', () => {
  let queued: string[];
  let unsubscribe: () => void;

  beforeEach(() => {
    jest.useFakeTimers();
    setReducedMotion(false);
    act(() => useAnimationQueue.getState().reset());
    queued = [];
    unsubscribe = useAnimationQueue.subscribe((state, before) => {
      for (const { id } of state.active)
        if (!before.active.some((other) => other.id === id)) queued.push(id);
    });
  });

  afterEach(() => {
    unsubscribe();
    act(() => useAnimationQueue.getState().reset());
    jest.useRealTimers();
  });

  it('limits a computer skip to the final round, including units with no new hit', () => {
    const round = (first: number, turn: number) =>
      volley(first).map((event) => ({ ...event, turn }));
    const view = (events: readonly IGameEvent[]) => (
      <ComputerDamageContext.Provider value>
        <HexMapDisplay
          projectionMode="tabletop"
          size={hexagonOf(3)}
          selectedHex={null}
          tokens={[attacker, target]}
          events={events}
        />
      </ComputerDamageContext.Provider>
    );
    const { rerender } = render(view([created]));
    // A normal spectator step includes the opening of the next round.
    const past = [
      created,
      ...round(1, 1),
      ...round(6, 2),
      {
        ...makeEvent(
          GameEventType.PhaseChanged,
          { fromPhase: GamePhase.End, toPhase: GamePhase.Initiative },
          10,
        ),
        turn: 3,
        phase: GamePhase.Initiative,
      },
    ];
    rerender(view(past));
    advance(100);
    expect(screen.getByTestId('damage-floater-entry')).toHaveTextContent(
      '-12 LA',
    );
    const skipped = [
      ...past,
      ...round(11, 3),
      ...round(16, 4),
      ...round(21, 4),
    ];
    rerender(view(skipped));
    advance(100);
    expect(screen.getByTestId('damage-floater-entry')).toHaveTextContent(
      '-24 LA',
    );
    rerender(
      view([...skipped, { ...created, id: 'next', sequence: 30, turn: 5 }]),
    );
    advance(100);
    expect(screen.queryByTestId('damage-floater-entry')).toBeNull();
  });

  it('puts shutdown and unconsciousness on the watched tag and clears both on rewind', () => {
    const view = (events: readonly IGameEvent[]) => (
      <ComputerDamageContext.Provider value>
        <HexMapDisplay
          projectionMode="tabletop"
          size={hexagonOf(3)}
          selectedHex={null}
          tokens={[attacker, target]}
          events={events}
        />
      </ComputerDamageContext.Provider>
    );
    const { rerender } = render(view([created]));
    rerender(
      view([
        created,
        makeEvent(
          GameEventType.ShutdownCheck,
          {
            unitId: 'target',
            heatLevel: 18,
            targetNumber: 6,
            roll: 4,
            shutdownOccurred: true,
          },
          1,
        ),
        makeEvent(
          GameEventType.PilotHit,
          {
            unitId: 'target',
            totalWounds: 2,
            wounds: 1,
            source: 'head_hit',
            consciousnessCheckRequired: true,
            consciousnessCheckPassed: false,
          },
          2,
        ),
      ]),
    );
    const tag = () =>
      screen
        .getAllByTestId('tabletop-label')
        .find((node) => node.getAttribute('data-unit-id') === 'target')!;
    expect(tag().querySelector('[data-icon-name="power"]')).toBeInTheDocument();
    expect(
      tag().querySelector('[data-icon-name="unconscious"]'),
    ).toBeInTheDocument();
    expect(tag().querySelector('title')).toHaveTextContent(
      /powered down.*pilot unconscious/i,
    );
    expect(screen.queryByTestId('shutdown-label')).toBeNull();
    rerender(view([created]));
    expect(
      tag().querySelector(
        '[data-icon-name="power"],[data-icon-name="unconscious"]',
      ),
    ).toBeNull();
  });

  it('keeps readings on a visible passenger without a plate and clears them in fog', () => {
    const view = (events: readonly IGameEvent[], hidden = false) => (
      <ComputerDamageContext.Provider value>
        <HexMapDisplay
          projectionMode="tabletop"
          size={hexagonOf(3)}
          selectedHex={null}
          tokens={[
            attacker,
            {
              ...target,
              position: attacker.position,
              unitType: TokenUnitType.BattleArmor,
              mountedOn: 'attacker',
              trooperCount: 4,
              ...(hidden
                ? {
                    fogStatus: 'lastKnown' as const,
                    lastKnownPosition: attacker.position,
                  }
                : {}),
            },
          ]}
          events={events}
        />
      </ComputerDamageContext.Provider>
    );
    const { rerender } = render(view([created]));
    const events = [
      created,
      ...volley(1),
      makeEvent(
        GameEventType.ShutdownCheck,
        {
          unitId: 'target',
          heatLevel: 18,
          targetNumber: 6,
          roll: 4,
          shutdownOccurred: true,
        },
        5,
      ),
      makeEvent(
        GameEventType.PilotHit,
        {
          unitId: 'target',
          totalWounds: 2,
          wounds: 1,
          source: 'head_hit',
          consciousnessCheckRequired: true,
          consciousnessCheckPassed: false,
        },
        6,
      ),
    ];
    rerender(view(events));
    advance(100);
    const reading = screen.getByTestId('loose-feedback');
    expect(reading).toHaveTextContent('-12 LA');
    expect(
      reading.querySelector('[data-icon-name="power"]'),
    ).toBeInTheDocument();
    expect(
      reading.querySelector('[data-icon-name="unconscious"]'),
    ).toBeInTheDocument();
    const killed = [
      ...events,
      makeEvent(
        GameEventType.PilotHit,
        {
          unitId: 'target',
          totalWounds: 6,
          wounds: 4,
          source: 'head_hit',
          consciousnessCheckRequired: false,
        },
        7,
      ),
    ];
    rerender(view(killed));
    expect(screen.getByTestId('loose-feedback')).toHaveTextContent(
      /pilot killed/i,
    );
    rerender(view(killed, true));
    expect(screen.queryByTestId('loose-feedback')).toBeNull();
    expect(screen.queryByTestId('damage-floater-entry')).toBeNull();
  });

  it('keeps computer damage and pilot loss inside the measured tabletop tag', () => {
    const killed = makeEvent(
      GameEventType.PilotHit,
      {
        unitId: 'target',
        totalWounds: 6,
        wounds: 1,
        source: 'head_hit',
        consciousnessCheckRequired: false,
      },
      30,
    );
    const view = (events: readonly IGameEvent[]) => (
      <ComputerDamageContext.Provider value>
        <HexMapDisplay
          projectionMode="tabletop"
          size={hexagonOf(3)}
          selectedHex={null}
          tokens={[attacker, target]}
          events={events}
        />
      </ComputerDamageContext.Provider>
    );
    const { rerender } = render(view([created]));
    rerender(view([created, ...volley(1), ...volley(11), killed]));
    advance(100);
    const total = screen.getByTestId('damage-floater-entry');
    expect(total).toHaveTextContent('-24 LA');
    const tag = total.closest('[data-testid="tabletop-label"]');
    expect(tag).toHaveAttribute('data-unit-id', 'target');
    expect(tag).toHaveTextContent(/pilot killed/i);
    expect(screen.queryByTestId('pilot-killed-banner')).toBeNull();
    advance(1300);
    expect(screen.queryByTestId('damage-floater-entry')).toBeNull();
    expect(
      screen.getByText(/pilot killed/i, { selector: 'tspan' }),
    ).toBeInTheDocument();
    rerender(view([created]));
    expect(
      screen.queryByText(/pilot killed/i, { selector: 'tspan' }),
    ).toBeNull();
  });

  it.each([
    ['tabletop', { q: 0, r: 0 }],
    ['tabletop', { q: 1, r: 0 }],
    ['topDown', { q: 0, r: 0 }],
  ] as const)(
    'paints a living unit above %s wreckage at %j',
    (mode, position) => {
      render(
        <HexMapDisplay
          projectionMode={mode}
          size={hexagonOf(3)}
          selectedHex={null}
          tokens={[attacker, { ...target, position, isDestroyed: true }]}
          events={[created, destroyed]}
        />,
      );
      const live = screen.getByTestId('unit-token-attacker');
      const wreck = screen.getByTestId('unit-token-target');
      expect(screen.getByTestId('unit-destroyed-overlay')).not.toHaveAttribute(
        'stroke',
        '#dc2626',
      );
      for (const part of ['wreck-marker-target', 'wreck-badge-target']) {
        expect(
          wreck.compareDocumentPosition(screen.getByTestId(part)) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          screen.getByTestId(part).compareDocumentPosition(live) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
    },
  );

  it.each([false, true])(
    'plays nothing from a saved log (reduced motion: %s)',
    (reduced) => {
      setReducedMotion(reduced);
      render(frame([created, ...volley(1), ...volley(11), destroyed]));
      expect(playedSoon()).toEqual([]);
      expect(queued).toEqual([]);
    },
  );

  it.each([false, true])(
    'plays what arrives right after opening, once (reduced motion: %s)',
    (reduced) => {
      setReducedMotion(reduced);
      const saved = [created, ...volley(1)];
      const { rerender } = render(frame(saved));
      rerender(frame([...saved, ...volley(11)]));
      // A reduced-motion shake is damped, not dropped, for a 12-point hit.
      expect(playedSoon()).toEqual(
        expect.arrayContaining(VOLLEY_EFFECTS.filter((e) => e !== 'shake')),
      );
      expect(queued).toEqual(['attack-effect:battle:attack_resolved-11']);
      expect(playing()).toEqual([]);
      rerender(frame([...saved, ...volley(11), smoke]));
      expect(playedSoon()).toEqual([]);
    },
  );

  it('plays the first moves of a battle that has just begun', () => {
    const { rerender } = render(frame([created]));
    rerender(frame([created, ...volley(1), destroyed]));
    expect(playedSoon()).toEqual(DESTROYED_EFFECTS);
    expect(screen.queryByTestId('crit-hit-glyph')).toBeNull();
  });

  it('treats a log that loads after an empty first render as already played', () => {
    const { rerender } = render(frame([]));
    rerender(frame([]));
    const saved = [created, ...volley(1)];
    rerender(frame(saved));
    expect(playedSoon()).toEqual([]);
    rerender(frame([...saved, ...volley(11)]));
    expect(playedSoon()).toEqual(VOLLEY_EFFECTS);
  });

  it('keeps lasting marks and shows them at once', () => {
    const { container, rerender } = render(
      frame([created, ...volley(1), smoke]),
    );
    expect(
      container.querySelector('[data-testid^="smoke-puff-target"]'),
    ).not.toBeNull();
    rerender(frame([created, ...volley(1), smoke, destroyed]));
    expect(screen.getByTestId('wreck-marker-target')).toBeInTheDocument();
    // The destruction itself is news: its debris plays, then only the wreck.
    expect(playing()).toContain('debris');
    advance(800);
    expect(playing()).not.toContain('debris');
    expect(screen.getByTestId('wreck-marker-target')).toBeInTheDocument();
  });

  it('plays news under Strict Mode, where mounting effects run twice', () => {
    const saved = [created, ...volley(1)];
    const { rerender } = render(<StrictMode>{frame(saved)}</StrictMode>);
    expect(playedSoon()).toEqual([]);
    rerender(
      <StrictMode>{frame([...saved, ...volley(11), destroyed])}</StrictMode>,
    );
    expect(playedSoon()).toEqual(DESTROYED_EFFECTS);
  });

  it('opens another battle, or the same one again, without its past', () => {
    const saved = [created, ...volley(1)];
    const first = render(frame(saved));
    first.rerender(frame([...saved, ...volley(11)]));
    advance(2000);
    first.rerender(frame([created, ...volley(21)], { mapId: 'other' }));
    expect(playedSoon()).toEqual([]);
    first.unmount();
    render(frame([...saved, ...volley(11)]));
    expect(playedSoon()).toEqual([]);
  });

  it('does not play hits again when the view changes and remounts the tokens', () => {
    const saved = [created, ...volley(1)];
    const { rerender } = render(frame(saved));
    rerender(frame([...saved, ...volley(11)]));
    advance(2000);
    const drawn = () =>
      screen
        .getByTestId('map-projection-layer')
        .getAttribute('data-projection-mode');
    const before = drawn();
    fireEvent.click(screen.getByTestId('projection-toggle'));
    expect(drawn()).not.toBe(before);
    expect(playedSoon()).toEqual([]);
    rerender(frame([...saved, ...volley(11), ...volley(21)]));
    expect(playedSoon()).toEqual(VOLLEY_EFFECTS);
  });

  describe('a log told again under other ids', () => {
    /** As the record of a match with hidden information: more in it, too. */
    const record = (events: readonly IGameEvent[]) =>
      events.map((event) => ({
        ...event,
        id: `recorded-${event.id}`,
        payload: Object.assign({ untold: true }, event.payload),
      }));
    const saved = [created, ...volley(1)];
    const log = [...saved, ...volley(20)];
    /** What the viewer was not told, before the last hit they saw. */
    const hidden = volley(10);
    const full = [...saved, ...hidden, ...volley(20)];

    it('plays nothing of it, not even what had been hidden', () => {
      const { rerender } = render(frame(saved));
      rerender(frame(log));
      advance(2000);
      queued.length = 0;
      rerender(frame(record(full)));
      expect(playedSoon()).toEqual([]);
      expect(queued).toEqual([]);
    });

    it('lets each effect in the air run on and end once', () => {
      const { rerender } = render(frame(saved));
      rerender(frame(log));
      advance(60);
      const before = playing();
      expect(before).toEqual(expect.arrayContaining(['attack', 'pilot']));
      rerender(frame(record(full)));
      expect(playing()).toEqual(before);
      expect(playedSoon()).toEqual(VOLLEY_EFFECTS);
      expect(playing()).toEqual([]);
      expect(queued).toEqual(['attack-effect:battle:attack_resolved-20']);
    });

    it('plays what comes after it, then and later, and once', () => {
      const { rerender } = render(frame(saved));
      rerender(frame(log));
      advance(2000);
      queued.length = 0;
      rerender(frame(record([...full, ...volley(30)])));
      expect(playedSoon()).toEqual(VOLLEY_EFFECTS);
      rerender(frame(record([...full, ...volley(30), ...volley(40)])));
      expect(playedSoon()).toEqual(VOLLEY_EFFECTS);
      rerender(frame(record([...full, ...volley(30), ...volley(40)])));
      expect(playedSoon()).toEqual([]);
      expect(queued).toEqual([
        'attack-effect:battle:recorded-attack_resolved-30',
        'attack-effect:battle:recorded-attack_resolved-40',
      ]);
    });

    it('tells events of the same moment apart by what they say', () => {
      const at = (events: readonly IGameEvent[], who: string) =>
        events.map((event) => ({
          ...event,
          id: `${who}-${event.id}`,
          timestamp: '2026-04-29T00:00:09.000Z',
          payload: {
            ...event.payload,
            ...('attackerId' in event.payload ? { attackerId: who } : {}),
          } as IGameEvent['payload'],
        }));
      const one = at(volley(1).slice(0, 1), 'attacker');
      const other = at(volley(1).slice(0, 1), 'target');
      // The other shot fell in the same millisecond and was not told yet.
      const playedOf = (full: readonly IGameEvent[]) => {
        const { rerender, unmount } = render(frame([created]));
        rerender(frame([created, ...one]));
        advance(2000);
        queued.length = 0;
        rerender(frame(record(full)));
        advance(2000);
        unmount();
        return [...queued];
      };
      expect(playedOf([created, ...one, ...other])).toEqual([
        'attack-effect:battle:recorded-target-attack_resolved-1',
      ]);
      expect(playedOf([created, ...other, ...one])).toEqual([]);
    });
  });

  describe('replay', () => {
    const log = [created, ...volley(1), ...volley(11)];
    /** The replay screens pass the prefix up to and including the cursor. */
    const at = (index: number) =>
      frame(log.slice(0, index + 1), {
        mapId: 'replay',
        playhead: log[index].id,
      });

    it('opened in the middle plays only the event at the cursor', () => {
      render(at(5));
      expect(queued).toEqual(['attack-effect:replay:attack_resolved-11']);
      expect(playing()).toEqual(['attack']);
      expect(playedSoon()).toEqual(['attack']);
    });

    it('opened on a hit floats that hit', () => {
      render(at(6));
      expect(playedSoon()).toEqual(['flash', 'number', 'shake']);
      expect(queued).toEqual([]);
    });

    it('plays an attack again after stepping back over it, before or after opening', () => {
      const { rerender } = render(at(5));
      advance(1000);
      expect(playing()).toEqual([]);
      rerender(at(4));
      rerender(at(5));
      expect(playing()).toEqual(['attack']);
      advance(1000);
      rerender(at(0));
      rerender(at(1));
      expect(queued).toEqual([
        'attack-effect:replay:attack_resolved-11',
        'attack-effect:replay:attack_resolved-11',
        'attack-effect:replay:attack_resolved-1',
      ]);
      expect(playing()).toContain('attack');
    });

    it('floats an earlier hit when the cursor steps back onto it', () => {
      const { rerender } = render(at(3));
      advance(2000);
      rerender(at(2));
      expect(playedSoon()).toContain('number');
    });
  });
});
