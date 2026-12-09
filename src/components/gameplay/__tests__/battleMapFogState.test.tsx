/**
 * Battle-map fog when visibility changes after an event (2.7.2 F6, round 3).
 *
 * `battleMapFogEffects.test.tsx` pins what an unseen unit shows when an
 * event arrives. These tests pin what happens afterwards:
 * - an attack seen in full stops drawing once an end drops into fog;
 * - a unit that comes back into view shows its current state (shutdown,
 *   restart, pilot) without replaying what happened in fog;
 * - under fog, a token with no fog status is withheld;
 * - a render React discards leaves no witnessed verdict behind;
 * - LOS and camera centring use a last-known contact's ghost hex.
 */
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import React, { Suspense, useCallback } from 'react';

import type { IGameEvent, IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { AttackEffectsLayer } from '@/components/gameplay/effects/AttackEffectsLayer';
import { useWitnessedEvents } from '@/components/gameplay/fogVisibility';
import { useGameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';
import { noopInteraction } from '@/components/gameplay/GameplayLayout.sections';
import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { UnitTokenForType } from '@/components/gameplay/UnitToken/UnitTokenForType';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

jest.mock('@/hooks/useReducedMotion', () => ({
  ...jest.requireActual('@/hooks/useReducedMotion'),
  usePrefersReducedMotion: jest.fn(() => false),
}));

const OWN_HEX: IHexCoordinate = { q: 0, r: 2 };
const GHOST_HEX: IHexCoordinate = { q: 2, r: 0 };
const LIVE_HEX: IHexCoordinate = { q: 4, r: -3 };

function mechToken(
  unitId: string,
  overrides: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side: GameSide.Opponent,
    position: LIVE_HEX,
    facing: Facing.Southwest,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId.toUpperCase(),
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

const OWN = mechToken('own', { side: GameSide.Player, position: OWN_HEX });
const ENEMY_IN_VIEW = mechToken('enemy');
const ENEMY_GHOST = mechToken('enemy', {
  fogStatus: 'lastKnown',
  lastKnownPosition: GHOST_HEX,
});

let sequence = 0;
function gameEvent(
  id: string,
  type: GameEventType,
  payload: Record<string, unknown>,
): IGameEvent {
  sequence += 1;
  return {
    id,
    gameId: 'game',
    sequence,
    timestamp: '2026-12-09T00:00:00.000Z',
    type,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload,
  } as unknown as IGameEvent;
}

function damage(id: string, unitId: string): IGameEvent {
  return gameEvent(id, GameEventType.DamageApplied, {
    unitId,
    location: 'center_torso',
    damage: 7,
    armorRemaining: 4,
    structureRemaining: 10,
    locationDestroyed: false,
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  act(() => {
    useAnimationQueue.getState().reset();
  });
});

afterEach(() => {
  act(() => {
    useAnimationQueue.getState().reset();
  });
  jest.useRealTimers();
});

describe('an attack seen in full, then an end drops into fog', () => {
  it('stops drawing instead of following the unseen end’s live hex', () => {
    const events = [
      gameEvent('seen', GameEventType.AttackResolved, {
        attackerId: 'own',
        targetId: 'enemy',
        weaponId: 'medium-laser',
        weaponName: 'Medium Laser',
        roll: 9,
        toHitNumber: 7,
        hit: true,
        location: 'center_torso',
        damage: 5,
      }),
    ];
    const layer = (tokens: readonly IUnitToken[]) => (
      <svg>
        <AttackEffectsLayer mapId="fog-map" events={events} tokens={tokens} />
      </svg>
    );
    const view = render(layer([OWN, ENEMY_IN_VIEW]));
    expect(screen.getByTestId('attack-effect-event-seen')).toBeInTheDocument();

    view.rerender(layer([OWN, ENEMY_GHOST]));

    expect(screen.queryByTestId('attack-effect-event-seen')).toBeNull();
    const live = hexToPixel(LIVE_HEX);
    expect(
      view.container.querySelector(
        `[data-end-x="${live.x}"][data-end-y="${live.y}"]`,
      ),
    ).toBeNull();
  });
});

describe('a contact that comes back into view', () => {
  function tokenView(token: IUnitToken, events: readonly IGameEvent[]) {
    return (
      <svg>
        <UnitTokenForType
          token={token}
          onClick={jest.fn()}
          events={events}
          allTokens={[token]}
        />
      </svg>
    );
  }

  function settle(): void {
    act(() => {
      jest.advanceTimersByTime(0);
    });
  }

  const shutdown = gameEvent('shutdown', GameEventType.ShutdownCheck, {
    unitId: 'enemy',
    heatLevel: 26,
    targetNumber: 8,
    roll: 4,
    shutdownOccurred: true,
  });
  const restart = gameEvent('restart', GameEventType.StartupAttempt, {
    unitId: 'enemy',
    targetNumber: 6,
    roll: 9,
    success: true,
  });

  it('shows it running after it restarted in fog, without replaying the startup', () => {
    const view = render(tokenView(ENEMY_IN_VIEW, [shutdown]));
    settle();
    expect(screen.getByTestId('shutdown-overlay')).toBeInTheDocument();

    view.rerender(tokenView(ENEMY_GHOST, [shutdown, restart]));
    settle();
    view.rerender(tokenView(ENEMY_IN_VIEW, [shutdown, restart]));
    settle();

    expect(screen.queryByTestId('shutdown-overlay')).toBeNull();
    expect(screen.queryByTestId('startup-pulse')).toBeNull();
  });

  it('shows it shut down after it shut down in fog', () => {
    const view = render(tokenView(ENEMY_IN_VIEW, []));
    settle();
    view.rerender(tokenView(ENEMY_GHOST, [shutdown]));
    settle();
    expect(screen.queryByTestId('shutdown-overlay')).toBeNull();

    view.rerender(tokenView(ENEMY_IN_VIEW, [shutdown]));
    settle();

    expect(screen.getByTestId('shutdown-overlay')).toBeInTheDocument();
  });

  it('shows the pilot killed in fog, without replaying the wound pulse', () => {
    const killed = gameEvent('pilot-killed', GameEventType.PilotHit, {
      unitId: 'enemy',
      wounds: 3,
      totalWounds: 6,
      source: 'head_hit',
      consciousnessCheckRequired: false,
    });
    const view = render(tokenView(ENEMY_IN_VIEW, []));
    settle();
    view.rerender(tokenView(ENEMY_GHOST, [killed]));
    settle();
    expect(screen.queryByTestId('pilot-killed-banner')).toBeNull();

    view.rerender(tokenView(ENEMY_IN_VIEW, [killed]));
    settle();

    expect(screen.getByTestId('pilot-killed-banner')).toBeInTheDocument();
    expect(screen.queryByTestId('pilot-wound-pulse')).toBeNull();
  });
});

describe('fog on, a token with no fog status', () => {
  const mapProps = {
    mapId: 'fog-map',
    radius: 6,
    selectedHex: null,
    events: [damage('hit-unmarked', 'enemy')],
  };

  it('is withheld from the map, with no floater or live hex', () => {
    render(
      <HexMapDisplay
        {...mapProps}
        fogOfWar
        tokens={[{ ...OWN, fogStatus: 'visible' }, ENEMY_IN_VIEW]}
      />,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });

    expect(screen.getByTestId('unit-token-own')).toBeInTheDocument();
    expect(screen.queryByTestId('unit-token-enemy')).toBeNull();
    expect(screen.queryByTestId('damage-floater-entry')).toBeNull();
  });

  it('still shows everything when fog is off (replay, spectator)', () => {
    render(<HexMapDisplay {...mapProps} tokens={[OWN, ENEMY_IN_VIEW]} />);
    act(() => {
      jest.advanceTimersByTime(0);
    });

    expect(screen.getByTestId('unit-token-enemy')).toBeInTheDocument();
    expect(screen.getByTestId('damage-floater-entry')).toBeInTheDocument();
  });
});

describe('witnessed-event verdicts', () => {
  const never = new Promise<never>(() => {});

  function Probe({
    events,
    visible,
    suspend,
  }: {
    readonly events: readonly IGameEvent[];
    readonly visible: boolean;
    readonly suspend: boolean;
  }): React.ReactElement {
    const isWitnessed = useCallback(() => visible, [visible]);
    const witnessed = useWitnessedEvents(events, isWitnessed) ?? [];
    if (suspend) throw never;
    return (
      <span data-testid="witnessed">
        {witnessed.map((event) => event.id).join(',')}
      </span>
    );
  }

  function probe(
    events: readonly IGameEvent[],
    visible: boolean,
    suspend: boolean,
  ) {
    return (
      <Suspense fallback={<span data-testid="suspended" />}>
        <Probe events={events} visible={visible} suspend={suspend} />
      </Suspense>
    );
  }

  it('keeps no verdict from a render React discards', () => {
    const hit = damage('discarded-hit', 'enemy');
    const view = render(probe([], true, false));
    // Judged visible during a render that suspends and is thrown away...
    view.rerender(probe([hit], true, true));
    // ...then first committed while the unit is unseen.
    view.rerender(probe([hit], false, false));

    expect(screen.getByTestId('witnessed')).toHaveTextContent(/^$/);
  });
});

describe('a selected last-known contact', () => {
  it('draws the line of sight from its ghost hex, not its live hex', () => {
    render(
      <HexMapDisplay
        mapId="fog-map"
        radius={6}
        selectedHex={null}
        tokens={[OWN, { ...ENEMY_GHOST, isSelected: true }]}
      />,
    );
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    fireEvent.mouseEnter(screen.getByTestId('hex-0-0'));

    const line = screen.getByTestId('los-line');
    const ghost = hexToPixel(GHOST_HEX);
    expect(line).toHaveAttribute('x1', String(ghost.x));
    expect(line).toHaveAttribute('y1', String(ghost.y));
  });

  function renderControls(selectedUnitId: string | null) {
    const centerOn = jest.fn();
    const onUnitSelect = jest.fn();
    const hook = renderHook(() =>
      useGameplayLayoutControls({
        tokens: [OWN, ENEMY_GHOST],
        selectedUnitId,
        mapInteraction: { ...noopInteraction, centerOn },
        onUnitSelect,
      }),
    );
    return { centerOn, onUnitSelect, hook };
  }

  it('centres the camera on its ghost hex on double-click', () => {
    const { centerOn, onUnitSelect, hook } = renderControls(null);

    act(() => hook.result.current.handleTokenDoubleClick('enemy'));

    expect(onUnitSelect).toHaveBeenCalledWith('enemy');
    expect(centerOn).toHaveBeenCalledWith(GHOST_HEX, expect.anything());
  });

  it('centres the camera on its ghost hex from the centre hotkey', () => {
    const { centerOn } = renderControls('enemy');

    fireEvent.keyDown(document.body, { key: ' ' });

    expect(centerOn).toHaveBeenCalledWith(GHOST_HEX, expect.anything());
    expect(centerOn).not.toHaveBeenCalledWith(LIVE_HEX, expect.anything());
  });
});
