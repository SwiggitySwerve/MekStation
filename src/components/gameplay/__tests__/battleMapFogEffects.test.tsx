/**
 * Fog privacy of the battle-map effect layers (2.7.2 F6).
 *
 * The map receives the full event log, so every per-unit effect must fail
 * closed: a unit the viewer can't currently see (token `fogStatus`
 * `lastKnown` / `hidden`, or no token at all) gets no attack effect, damage
 * number, crit, pilot, heat or persistent effect, and its accessible text
 * carries only what the fog model gives the viewer (the last-known hex, not
 * the live hex or facing). A destruction the viewer was told of stays visible
 * after the unit goes out of sight; the fog filter delivers no
 * `UnitDestroyed` for a unit the viewer did not know at the time.
 */
import { act, render, renderHook, screen } from '@testing-library/react';
import React from 'react';

import type {
  IGameEvent,
  IHexCoordinate,
  IUnitToken,
  UnitFogStatus,
} from '@/types/gameplay';

import { AttackEffectsLayer } from '@/components/gameplay/effects/AttackEffectsLayer';
import { PersistentEffectsLayer } from '@/components/gameplay/effects/PersistentEffectsLayer';
import { formatIsometricSceneTokenLabel } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.isometricSceneLabels';
import { UnitTokenForType } from '@/components/gameplay/UnitToken/UnitTokenForType';
import {
  projectEvents,
  projectThermalVisualState,
} from '@/components/gameplay/UnitToken/UnitTokenForType.projectors';
import { useScreenShake } from '@/hooks/useScreenShake';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

import { fogEventFactory, fogMechTokenAt } from './battleMapFog.test-helpers';

jest.mock('@/hooks/useReducedMotion', () => ({
  ...jest.requireActual('@/hooks/useReducedMotion'),
  usePrefersReducedMotion: jest.fn(() => false),
}));

const LIVE_HEX: IHexCoordinate = { q: 4, r: -1 };
const GHOST_HEX: IHexCoordinate = { q: 1, r: 0 };

const NOT_VISIBLE: readonly UnitFogStatus[] = ['lastKnown', 'hidden'];

const mechToken = fogMechTokenAt(LIVE_HEX);

function fogged(unitId: string, fogStatus: UnitFogStatus): IUnitToken {
  return mechToken(unitId, { fogStatus, lastKnownPosition: GHOST_HEX });
}

const gameEvent = fogEventFactory();

function attack(
  id: string,
  attackerId: string | undefined,
  targetId: string,
  extra: Record<string, unknown> = {},
): IGameEvent {
  return gameEvent(
    id,
    GameEventType.AttackResolved,
    {
      ...(attackerId ? { attackerId } : {}),
      targetId,
      weaponId: 'medium-laser',
      weaponName: 'Medium Laser',
      roll: 9,
      toHitNumber: 7,
      hit: true,
      location: 'center_torso',
      damage: 5,
      ...extra,
    },
    attackerId,
  );
}

/** Every per-unit event the token effects read, all aimed at `unitId`. */
function perUnitEvents(unitId: string): IGameEvent[] {
  return [
    gameEvent('dmg', GameEventType.DamageApplied, {
      unitId,
      location: 'center_torso',
      damage: 12,
      armorRemaining: 4,
      structureRemaining: 10,
      locationDestroyed: false,
    }),
    gameEvent('crit', GameEventType.CriticalHitResolved, {
      unitId,
      location: 'center_torso',
      slotIndex: 3,
      componentType: 'engine',
      componentName: 'Fusion Engine',
      effect: 'engine hit',
      destroyed: true,
    }),
    gameEvent('pilot', GameEventType.PilotHit, {
      unitId,
      wounds: 1,
      totalWounds: 1,
      source: 'head_hit',
      consciousnessCheckRequired: true,
      consciousnessCheckPassed: true,
    }),
    gameEvent('heat', GameEventType.HeatGenerated, {
      unitId,
      amount: 20,
      source: 'weapons',
      newTotal: 26,
      previousTotal: 6,
    }),
    gameEvent('shutdown', GameEventType.ShutdownCheck, {
      unitId,
      heatLevel: 26,
      targetNumber: 8,
      roll: 4,
      shutdownOccurred: true,
    }),
    gameEvent('ammo', GameEventType.AmmoExplosion, {
      unitId,
      location: 'left_torso',
      damage: 20,
    }),
  ];
}

const TOKEN_EFFECT_TEST_IDS = [
  'damage-floater-entry',
  'crit-hit-burst',
  'pilot-wound-flash',
  'shutdown-overlay',
  'ammo-explosion-aura',
] as const;

function renderToken(token: IUnitToken, events: readonly IGameEvent[]) {
  const view = render(
    <svg>
      <UnitTokenForType
        token={token}
        onClick={jest.fn()}
        events={events}
        allTokens={[token]}
      />
    </svg>,
  );
  act(() => {
    jest.advanceTimersByTime(0);
  });
  return view;
}

beforeEach(() => {
  jest.useFakeTimers();
  useAnimationQueue.getState().reset();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AttackEffectsLayer under fog', () => {
  function renderLayer(
    events: readonly IGameEvent[],
    tokens: readonly IUnitToken[],
  ) {
    return render(
      <svg>
        <AttackEffectsLayer mapId="fog-map" events={events} tokens={tokens} />
      </svg>,
    );
  }

  function queuedEffectIds(): string[] {
    const { active, queue } = useAnimationQueue.getState();
    return [...active, ...queue]
      .filter((animation) => animation.mapId === 'fog-map')
      .map((animation) => animation.id);
  }

  it('draws an attack between two units the viewer can see (control)', () => {
    renderLayer(
      [attack('seen', 'own', 'enemy')],
      [mechToken('own', { side: GameSide.Player }), mechToken('enemy')],
    );
    expect(screen.getByTestId('attack-effect-event-seen')).toBeInTheDocument();
  });

  it.each(NOT_VISIBLE)(
    'draws nothing and queues nothing when the target is %s',
    (fogStatus) => {
      renderLayer(
        [attack('to-fog', 'own', 'enemy')],
        [
          mechToken('own', { side: GameSide.Player }),
          fogged('enemy', fogStatus),
        ],
      );
      expect(screen.queryByTestId('attack-effect-event-to-fog')).toBeNull();
      expect(queuedEffectIds()).toEqual([]);
    },
  );

  it.each(NOT_VISIBLE)('draws nothing when the attacker is %s', (fogStatus) => {
    renderLayer(
      [attack('from-fog', 'enemy', 'own')],
      [mechToken('own', { side: GameSide.Player }), fogged('enemy', fogStatus)],
    );
    expect(screen.queryByTestId('attack-effect-event-from-fog')).toBeNull();
    expect(queuedEffectIds()).toEqual([]);
  });

  it('draws nothing for an attack whose unit has no token', () => {
    renderLayer(
      [attack('untracked', 'ghost', 'own')],
      [mechToken('own', { side: GameSide.Player })],
    );
    expect(screen.queryByTestId('attack-effect-event-untracked')).toBeNull();
  });

  it('never replays an attack that arrived while an end was unseen', () => {
    const own = mechToken('own', { side: GameSide.Player });
    const events = [attack('in-fog', 'own', 'enemy')];
    const view = renderLayer(events, [own, fogged('enemy', 'lastKnown')]);
    view.rerender(
      <svg>
        <AttackEffectsLayer
          mapId="fog-map"
          events={[...events, attack('in-view', 'own', 'enemy')]}
          tokens={[own, mechToken('enemy')]}
        />
      </svg>,
    );
    expect(screen.queryByTestId('attack-effect-event-in-fog')).toBeNull();
    expect(
      screen.getByTestId('attack-effect-event-in-view'),
    ).toBeInTheDocument();
  });

  describe('when the shot takes out the only unit that saw the attacker', () => {
    const own = mechToken('own', {
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      fogStatus: 'visible',
    });
    const seen = mechToken('enemy', {
      position: GHOST_HEX,
      fogStatus: 'visible',
    });
    const wreck = { ...own, isDestroyed: true };
    const layer = (
      events: readonly IGameEvent[],
      tokens: readonly IUnitToken[],
    ) => (
      <svg>
        <AttackEffectsLayer mapId="fog-map" events={events} tokens={tokens} />
      </svg>
    );
    const last = attack('last', 'enemy', 'own', { weaponName: 'PPC' });
    const beam = () => screen.getByTestId('attack-effect-event-last').outerHTML;

    /** The shot as it is drawn while the attacker is still in view. */
    function beamInFullView(): string {
      const view = render(layer([last], [wreck, seen]));
      const drawn = beam();
      view.unmount();
      useAnimationQueue.getState().reset();
      return drawn;
    }

    it('still draws it, from where the attacker was last seen', () => {
      const inView = beamInFullView();
      const view = render(layer([], [own, seen]));
      // Its live hex is another one by now, and stays out of the picture.
      view.rerender(layer([last], [wreck, fogged('enemy', 'lastKnown')]));
      expect(beam()).toBe(inView);
    });

    it('draws it to its end when the loss is told just after it', () => {
      const inView = beamInFullView();
      const view = render(layer([last], [own, seen]));
      view.rerender(layer([last], [wreck, fogged('enemy', 'lastKnown')]));
      expect(beam()).toBe(inView);
    });

    it('draws nothing from an attacker the map does not mark', () => {
      const view = render(layer([], [own, seen]));
      view.rerender(layer([last], [wreck, fogged('enemy', 'hidden')]));
      expect(screen.queryByTestId('attack-effect-event-last')).toBeNull();
      expect(queuedEffectIds()).toEqual([]);
    });

    it('draws nothing from an attacker that was out of sight before it', () => {
      const ghost = fogged('enemy', 'lastKnown');
      const view = render(layer([], [own, ghost]));
      view.rerender(layer([last], [wreck, ghost]));
      expect(screen.queryByTestId('attack-effect-event-last')).toBeNull();
      expect(queuedEffectIds()).toEqual([]);
    });
  });

  it('draws nothing for a redacted attack (hidden attacker removed)', () => {
    renderLayer(
      [attack('redacted', undefined, 'own')],
      [mechToken('own', { side: GameSide.Player })],
    );
    expect(screen.queryByTestId('attack-effect-event-redacted')).toBeNull();
  });
});

describe('unit token effects under fog', () => {
  it('shows every per-unit effect on a visible enemy (control)', () => {
    const { container } = renderToken(
      mechToken('enemy'),
      perUnitEvents('enemy'),
    );
    expect(
      TOKEN_EFFECT_TEST_IDS.filter(
        (testId) => !container.querySelector(`[data-testid="${testId}"]`),
      ),
    ).toEqual([]);
    expect(
      container.querySelector('[data-testid^="hit-location-flash-"]'),
    ).not.toBeNull();
  });

  it.each(NOT_VISIBLE)(
    'shows no damage number, crit, pilot, heat, shutdown, ammo or hit flash on a %s contact',
    (fogStatus) => {
      const { container } = renderToken(
        fogged('enemy', fogStatus),
        perUnitEvents('enemy'),
      );
      for (const testId of TOKEN_EFFECT_TEST_IDS) {
        expect(container.querySelector(`[data-testid="${testId}"]`)).toBeNull();
      }
      expect(
        container.querySelector('[data-testid^="hit-location-flash"]'),
      ).toBeNull();
      expect(container.textContent).not.toContain('12');
    },
  );

  it.each([
    [undefined, true],
    ['lastKnown', false],
    ['hidden', false],
  ] as const)('a %s unit shows its heat glow: %s', (fogStatus, shown) => {
    const token = fogStatus ? fogged('enemy', fogStatus) : mechToken('enemy');
    const { container } = renderToken(
      token,
      perUnitEvents('enemy').filter((event) => event.id === 'heat'),
    );
    expect(container.querySelector('[data-testid="heat-glow"]') !== null).toBe(
      shown,
    );
    expect(container.textContent?.includes('Heat 26') ?? false).toBe(shown);
  });

  it('never replays hits taken in fog once the contact is back in view', () => {
    const hit = (id: string, damage: number) =>
      gameEvent(id, GameEventType.DamageApplied, {
        unitId: 'enemy',
        location: 'left_arm',
        damage,
      });
    const fogEvents = [hit('fog-hit', 7)];
    const view = renderToken(fogged('enemy', 'lastKnown'), fogEvents);
    const inView = mechToken('enemy');
    view.rerender(
      <svg>
        <UnitTokenForType
          token={inView}
          onClick={jest.fn()}
          events={fogEvents}
          allTokens={[inView]}
        />
      </svg>,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    expect(
      view.container.querySelector('[data-testid="damage-floater-entry"]'),
    ).toBeNull();

    view.rerender(
      <svg>
        <UnitTokenForType
          token={inView}
          onClick={jest.fn()}
          events={[...fogEvents, hit('seen-hit', 3)]}
          allTokens={[inView]}
        />
      </svg>,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const entries = view.container.querySelectorAll(
      '[data-testid="damage-floater-entry"]',
    );
    expect(Array.from(entries, (entry) => entry.textContent)).toEqual([
      '-3 LA',
    ]);
  });

  it('shows no startup pulse on a last-known contact', () => {
    const { container } = renderToken(fogged('enemy', 'lastKnown'), [
      gameEvent('startup', GameEventType.StartupAttempt, {
        unitId: 'enemy',
        targetNumber: 8,
        roll: 10,
        success: true,
      }),
    ]);
    expect(container.querySelector('[data-testid="startup-pulse"]')).toBeNull();
  });

  it('marks a last-known contact destroyed if the viewer was told', () => {
    const { container } = renderToken(fogged('enemy', 'lastKnown'), [
      gameEvent('kill', GameEventType.UnitDestroyed, {
        unitId: 'enemy',
        cause: 'damage',
      }),
    ]);
    expect(
      container.querySelector('[data-testid="unit-destroyed-overlay"]'),
    ).not.toBeNull();
  });

  it('draws no destroyed cross on a last-known contact from the live token flag alone', () => {
    const contact = { ...fogged('enemy', 'lastKnown'), isDestroyed: true };
    const { container } = renderToken(contact, []);
    expect(
      container.querySelector('[data-testid="unit-destroyed-overlay"]'),
    ).toBeNull();
  });

  it('keeps the live hex and facing of a last-known contact out of its accessible text', () => {
    renderToken(fogged('enemy', 'lastKnown'), []);
    const token = screen.getByTestId('unit-token-enemy');
    const label = token.getAttribute('aria-label') ?? '';
    expect(label).toContain('position 1,0');
    expect(label).not.toContain('4,-1');
    expect(label).not.toMatch(/facing/);
    expect(token.querySelector('title')?.textContent).not.toContain('4,-1');
    expect(token).not.toHaveAttribute('data-token-source-position');
    expect(token).not.toHaveAttribute('data-token-facing');
  });

  it('keeps live source position and facing for a visible unit (control)', () => {
    renderToken(mechToken('enemy'), []);
    const token = screen.getByTestId('unit-token-enemy');
    expect(token.getAttribute('aria-label')).toContain('source position 4,-1');
    expect(token).toHaveAttribute('data-token-facing', `${Facing.Southwest}`);
  });

  it('shows no carrier badge or damage number on a passenger at its last-known hex', () => {
    const host = mechToken('host', { position: GHOST_HEX });
    const passenger = {
      ...mechToken('ba', {
        fogStatus: 'lastKnown',
        lastKnownPosition: GHOST_HEX,
      }),
      unitType: TokenUnitType.BattleArmor,
      mountedOn: 'host',
      trooperCount: 4,
    } as IUnitToken;
    const events = [
      gameEvent('ba-dmg', GameEventType.DamageApplied, {
        unitId: 'ba',
        location: 'trooper_1',
        damage: 9,
      }),
    ];
    const { container } = render(
      <svg>
        <UnitTokenForType
          token={host}
          onClick={jest.fn()}
          events={events}
          allTokens={[host, passenger]}
        />
        <UnitTokenForType
          token={passenger}
          onClick={jest.fn()}
          events={events}
          allTokens={[host, passenger]}
        />
      </svg>,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const contact = screen.getByTestId('unit-token-ba');
    expect(screen.queryByTestId('ba-badge-ba')).toBeNull();
    expect(contact).toContainElement(screen.getByTestId('unknown-contact-ba'));
    expect(contact).toHaveAccessibleName(
      /Unknown contact; last known position 1,0/,
    );
    expect(
      container.querySelector('[data-testid="damage-floater-entry"]'),
    ).toBeNull();
    expect(contact.getAttribute('aria-label')).not.toContain('4,-1');
    expect(contact.getAttribute('aria-label')).not.toMatch(/facing/);
    expect(contact).not.toHaveAttribute('data-token-source-position');
    expect(container.textContent).not.toContain('9');
  });
});

describe('event projectors fail closed', () => {
  const events = [
    ...perUnitEvents('enemy'),
    gameEvent('kill', GameEventType.UnitDestroyed, { unitId: 'enemy' }),
  ];

  it('keeps only destruction for a unit the viewer cannot see', () => {
    expect(projectEvents('enemy', events, { visibleToViewer: false })).toEqual({
      critCount: 0,
      pilotHitCount: 0,
      unconscious: false,
      killed: false,
      destroyed: true,
      damageEntries: [],
    });
  });

  it('projects everything for a unit the viewer can see', () => {
    const state = projectEvents('enemy', events, { visibleToViewer: true });
    expect(state.critCount).toBe(1);
    expect(state.pilotHitCount).toBe(1);
    expect(state.damageEntries).toEqual([
      { id: 'dmg', amount: 12, variant: 'armor', location: 'CT' },
    ]);
  });

  it.each(['left_torso', 'left_torso_rear'])(
    'only counts the hit that took %s, then transfers through the lost arm and shell',
    (torso) => {
      const opening = gameEvent('start', GameEventType.GameCreated, {
        units: [
          {
            id: 'enemy',
            armorByLocation: {
              left_arm: 20,
              left_torso: 5,
              left_torso_rear: 5,
              center_torso: 10,
            },
            structureByLocation: {
              left_arm: 10,
              left_torso: 3,
              center_torso: 12,
            },
          },
        ],
      });
      const hit = (
        location: string,
        armorRemaining = 0,
        structureRemaining = 0,
      ) =>
        gameEvent(location, GameEventType.DamageApplied, {
          unitId: 'enemy',
          location,
          damage: 10,
          armorRemaining,
          structureRemaining,
        });
      const log = [
        opening,
        hit(torso),
        gameEvent('gone', GameEventType.LocationDestroyed, {
          unitId: 'enemy',
          location: torso,
        }),
        ...[
          hit('left_arm'),
          hit('left_torso_rear'),
          hit('left_torso'),
          hit('center_torso', 5, 12),
        ].map((event) => ({ ...event, turn: 2 })),
      ];
      const amounts = (round: number) =>
        projectEvents(
          'enemy',
          log,
          { visibleToViewer: true },
          round,
        ).damageEntries.map((d) => d.amount);
      expect(amounts(1)).toEqual([8]);
      expect(amounts(2)).toEqual([5]);
    },
  );

  it('shares aircraft structural integrity between arcs and excludes overkill', () => {
    const log = [
      gameEvent('start', GameEventType.GameCreated, {
        units: [
          {
            id: 'enemy',
            armorByLocation: { nose: 1, aft: 2 },
            structureByLocation: { si: 6 },
          },
        ],
      }),
      ...['nose', 'aft'].map((location, i) =>
        gameEvent(location, GameEventType.DamageApplied, {
          unitId: 'enemy',
          location,
          damage: 20,
          armorRemaining: 0,
          structureRemaining: i === 0 ? 4 : 0,
        }),
      ),
    ];
    expect(
      projectEvents(
        'enemy',
        log,
        { visibleToViewer: true },
        1,
      ).damageEntries.map((d) => d.amount),
    ).toEqual([3, 6]);
  });

  it('counts actual computer-round losses once through transfer and overkill', () => {
    const opening = gameEvent('start', GameEventType.GameCreated, {
      units: [
        {
          id: 'enemy',
          armorByLocation: {
            left_torso: 5,
            center_torso: 10,
            center_torso_rear: 2,
          },
          structureByLocation: { left_torso: 3, center_torso: 12 },
        },
      ],
    });
    const hit = (
      location: string,
      damage: number,
      armorRemaining: number,
      structureRemaining: number,
    ) =>
      gameEvent(location, GameEventType.DamageApplied, {
        unitId: 'enemy',
        location,
        damage,
        armorRemaining,
        structureRemaining,
      });
    const log = [
      opening,
      { ...hit('left_torso', 5, 0, 3), turn: 0 },
      hit('left_torso', 184, 0, 0),
      hit('center_torso_rear', 181, 0, 1),
      hit('center_torso', 20, 0, 0),
    ];
    const amounts = (visibleToViewer: boolean, round?: number) =>
      projectEvents('enemy', log, { visibleToViewer }, round).damageEntries.map(
        (d) => d.amount,
      );
    expect(amounts(true, 1)).toEqual([3, 13, 11]);
    expect(amounts(false, 1)).toEqual([]);
    expect(amounts(true)).toEqual([5, 184, 181, 20]);
  });

  it('projects no heat, shutdown or ammo state for a unit the viewer cannot see', () => {
    expect(
      projectThermalVisualState('enemy', events, { visibleToViewer: false }),
    ).toEqual({
      heat: 0,
      hasHeatEvent: false,
      isShutdown: false,
      startupAttemptId: null,
      startupSucceeded: false,
      ammoExplosionRisk: false,
    });
  });
});

describe('PersistentEffectsLayer under fog', () => {
  const locationDestroyed = gameEvent('loc', GameEventType.LocationDestroyed, {
    unitId: 'enemy',
    location: 'left_arm',
  });

  it('smokes a destroyed location on a visible unit (control)', () => {
    const { container } = render(
      <svg>
        <PersistentEffectsLayer
          tokens={[mechToken('enemy')]}
          events={[locationDestroyed]}
        />
      </svg>,
    );
    expect(
      container.querySelector('[data-testid="persistent-effects-layer"]'),
    ).not.toBeNull();
  });

  it.each(NOT_VISIBLE)(
    'draws no wreck, smoke or fire at the live hex of a %s contact',
    (fogStatus) => {
      const { container } = render(
        <svg>
          <PersistentEffectsLayer
            tokens={[
              { ...fogged('enemy', fogStatus), isDestroyed: true },
              fogged('other', fogStatus),
            ]}
            events={[
              locationDestroyed,
              {
                ...locationDestroyed,
                id: 'loc2',
                payload: { unitId: 'other', location: 'left_arm' },
              } as IGameEvent,
              perUnitEvents('other')[1],
            ]}
          />
        </svg>,
      );
      expect(
        container.querySelector('[data-testid="persistent-effects-layer"]'),
      ).toBeNull();
    },
  );
});

describe('isometric token label under fog', () => {
  it('omits the live source hex and facing of a last-known contact', () => {
    const token = fogged('enemy', 'lastKnown');
    const label = formatIsometricSceneTokenLabel({
      token,
      displayPosition: GHOST_HEX,
      foregroundBoost: false,
      combatProjectionValidTarget: undefined,
    });
    expect(label).toContain('map position 1,0');
    expect(label).not.toContain('4,-1');
    expect(label).not.toMatch(/facing/);
  });
});

describe('screen shake under fog', () => {
  const heavyHit = gameEvent('heavy', GameEventType.DamageApplied, {
    unitId: 'enemy',
    location: 'center_torso',
    damage: 20,
  });

  it('announces a heavy hit on a unit the viewer can see (control)', () => {
    const { result } = renderHook(() =>
      useScreenShake({ events: [heavyHit], tokens: [mechToken('enemy')] }),
    );
    expect(result.current.liveMessage).toBe('heavy hit');
  });

  it.each(NOT_VISIBLE)(
    'neither shakes nor announces a heavy hit on a %s contact',
    (fogStatus) => {
      const { result } = renderHook(() =>
        useScreenShake({
          events: [heavyHit],
          tokens: [fogged('enemy', fogStatus)],
        }),
      );
      expect(result.current.liveMessage).toBe('');
      expect(result.current.isShaking).toBe(false);
    },
  );

  it('neither shakes nor announces a heavy hit on a unit with no token', () => {
    const { result } = renderHook(() =>
      useScreenShake({ events: [heavyHit], tokens: [] }),
    );
    expect(result.current.liveMessage).toBe('');
  });
});

describe('hidden attacker, visible defender', () => {
  it('draws no attack line but keeps the defender’s own hit feedback', () => {
    const own = mechToken('own', { side: GameSide.Player });
    const tokens = [own, fogged('enemy', 'lastKnown')];
    const events = [
      attack('ambush', 'enemy', 'own'),
      gameEvent(
        'own-dmg',
        GameEventType.DamageApplied,
        {
          unitId: 'own',
          location: 'right_torso',
          damage: 6,
          armorRemaining: 2,
          structureRemaining: 10,
          locationDestroyed: false,
          sourceUnitId: 'enemy',
        },
        'enemy',
      ),
      gameEvent('own-crit', GameEventType.CriticalHitResolved, {
        unitId: 'own',
        location: 'right_torso',
        slotIndex: 1,
        componentType: 'weapon',
        componentName: 'Medium Laser',
        effect: 'weapon destroyed',
        destroyed: true,
      }),
      gameEvent('own-pilot', GameEventType.PilotHit, {
        unitId: 'own',
        wounds: 1,
        totalWounds: 1,
        source: 'head_hit',
        consciousnessCheckRequired: false,
      }),
    ];
    const { container } = render(
      <svg>
        <UnitTokenForType
          token={own}
          onClick={jest.fn()}
          events={events}
          allTokens={tokens}
        />
        <AttackEffectsLayer mapId="fog-map" events={events} tokens={tokens} />
      </svg>,
    );

    expect(screen.queryByTestId('attack-effect-event-ambush')).toBeNull();

    let flashSeen = false;
    let critSeen = false;
    let pilotSeen = false;
    let floaterText: string | null = null;
    for (let elapsed = 0; elapsed <= 3000; elapsed += 10) {
      act(() => {
        jest.advanceTimersByTime(elapsed === 0 ? 0 : 10);
      });
      floaterText ??=
        container.querySelector('[data-testid="damage-floater-entry"]')
          ?.textContent ?? null;
      flashSeen ||=
        container.querySelector('[data-testid^="hit-location-flash-own"]') !==
        null;
      critSeen ||=
        container.querySelector('[data-testid="crit-hit-burst"]') !== null;
      pilotSeen ||=
        container.querySelector('[data-testid="pilot-wound-flash"]') !== null;
    }
    expect(floaterText).toBe('-6 RT');
    expect(flashSeen).toBe(true);
    expect(critSeen).toBe(true);
    expect(pilotSeen).toBe(true);
  });
});

describe('last-known facing on the SVG board', () => {
  it('points a neutral wedge at the last observed facing without a silhouette', () => {
    renderToken(
      mechToken('enemy', {
        fogStatus: 'lastKnown',
        lastKnownPosition: GHOST_HEX,
        facing: Facing.Northeast,
      }),
      [],
    );
    const wedge = screen.getByTestId('last-observed-wedge-enemy');
    expect(wedge).toHaveAttribute('transform', 'rotate(60)');
    expect(wedge).toHaveAttribute('aria-hidden', 'true');
    expect(wedge).not.toHaveAttribute('data-facing');
    expect(screen.queryByTestId('mech-sprite')).toBeNull();
    const token = screen.getByTestId('unit-token-enemy');
    expect(token).not.toHaveAttribute('data-unit-type');
    expect(token).not.toHaveAttribute('data-token-facing');
    expect(token.getAttribute('aria-label') ?? '').not.toMatch(/mech|facing/i);
  });

  it('draws no wedge for a hidden contact with no last observation', () => {
    renderToken(fogged('enemy', 'hidden'), []);
    expect(screen.queryByTestId('last-observed-wedge-enemy')).toBeNull();
  });
});

it('marks a crew out only once nobody of it stayed awake', () => {
  const roll = (
    turn: number,
    crewRole: string,
    awake: boolean,
  ): IGameEvent => ({
    ...gameEvent(
      `roll-${turn}-${crewRole}`,
      GameEventType.ConsciousnessRolled,
      {
        unitId: 'enemy',
        targetNumber: 3,
        roll: awake ? 8 : 2,
        awake,
        crewRole,
      },
    ),
    turn,
  });
  const out = (...events: IGameEvent[]) =>
    projectEvents('enemy', events, { visibleToViewer: true }).unconscious;
  const first = [roll(1, 'Pilot', true), roll(1, 'Gunner', false)];
  expect(out(...first)).toBe(false);
  expect(out(...first, roll(2, 'Pilot', false))).toBe(true);
  expect(out(roll(1, 'Pilot', false), roll(1, 'Gunner', false))).toBe(true);
});
