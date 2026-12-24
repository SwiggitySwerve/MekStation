/**
 * Hosted v4 movement planning: automatic walk/run and evasion contours for
 * the viewer's own active mover, a pending preview of the chosen route, and
 * the pre-submit forecast. Previews never change what is sent.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type {
  IGameSession,
  IMovementCapability,
  IUnitToken,
} from '@/types/gameplay';
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import {
  networkedMoverContext,
  type NetworkedMovePreview,
} from '@/lib/multiplayer/hostedMovementPlan';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide, MovementType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { forecastAcceptedMove } from '@/utils/gameplay/movement/acceptedMoveForecast';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { NetworkedMoveForecast } from '../NetworkedGameSurface.moveForecast';
import {
  hostedMovementSession,
  SEATS,
  CAPABILITY,
  CAPABILITIES,
  freeNeighbour,
} from './hostedMovement.test-helpers';

jest.mock('@/utils/gameplay/movement/acceptedMoveForecast', () => {
  const actual = jest.requireActual(
    '@/utils/gameplay/movement/acceptedMoveForecast',
  );
  return { forecastAcceptedMove: jest.fn(actual.forecastAcceptedMove) };
});

const forecast = forecastAcceptedMove as jest.Mock;

function renderSurface(
  authoritative: IGameSession,
  options: {
    readonly capabilities?: ReadonlyMap<string, IMovementCapability>;
    readonly playerId?: string;
    readonly spectator?: boolean;
  } = {},
) {
  const mirror = buildMirrorSession(authoritative.events)!;
  const send = jest.fn((_intent: IGameIntent) => true);
  const surface = (capabilities = options.capabilities) => (
    <NetworkedGameSurface
      mirrorSession={mirror}
      mirrorEvents={authoritative.events}
      seats={SEATS}
      playerId={options.playerId ?? 'pid_host'}
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
      spectator={options.spectator}
      movementCapabilities={capabilities}
    />
  );
  const { rerender } = render(surface());
  return {
    mirror,
    send,
    supplyCapabilities: (next: ReadonlyMap<string, IMovementCapability>) =>
      rerender(surface(next)),
  };
}

beforeEach(() => forecast.mockClear());

describe('hosted movement contours', () => {
  it('draws walk, run and evasion contours for the local active mover automatically', () => {
    renderSurface(hostedMovementSession(), { capabilities: CAPABILITIES });
    const bands = screen.getByTestId('movement-bands');
    expect(within(bands).getByTestId('movement-band-walk')).toBeInTheDocument();
    expect(within(bands).getByTestId('movement-band-run')).toBeInTheDocument();
    expect(
      within(bands).getByTestId('movement-band-evasion'),
    ).toBeInTheDocument();
    expect(
      within(bands)
        .getAllByTestId('movement-band-mark')
        .map((mark) => mark.textContent),
    ).toContain('+1');
  });

  it('labels shared destinations with the drafted mode and keeps run-only hexes', () => {
    renderSurface(hostedMovementSession(), { capabilities: CAPABILITIES });
    const shared = document.querySelectorAll(
      '[data-reachable="true"][data-movement-option-states*="walk:reachable"][data-movement-option-states*="run:reachable"]',
    );
    expect(shared.length).toBeGreaterThan(0);
    for (const cell of shared)
      expect(cell).toHaveAttribute('data-movement-type', 'walk');
    expect(
      document.querySelectorAll(
        '[data-reachable="true"][data-movement-type="run"]',
      ).length,
    ).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole('combobox', { name: 'Movement mode' }), {
      target: { value: MovementType.Run },
    });
    for (const cell of shared)
      expect(cell).toHaveAttribute('data-movement-type', 'run');
  });

  it('draws nothing and says so when the match supplied no movement data', () => {
    renderSurface(hostedMovementSession());
    expect(screen.queryByTestId('movement-bands')).toBeNull();
    expect(
      screen.getByTestId('networked-move-planner-unavailable'),
    ).toHaveTextContent('did not supply movement data for this unit');
  });

  it('plans nothing while the other seat moves', () => {
    renderSurface(hostedMovementSession(), {
      capabilities: CAPABILITIES,
      playerId: 'pid_guest',
    });
    expect(screen.queryByTestId('movement-bands')).toBeNull();
    expect(
      screen.queryByTestId('networked-move-planner-unavailable'),
    ).toBeNull();
  });

  it('plans nothing for a spectator', () => {
    renderSurface(hostedMovementSession(), {
      capabilities: CAPABILITIES,
      spectator: true,
    });
    expect(screen.queryByTestId('movement-bands')).toBeNull();
  });

  it('keeps legacy simultaneous matches unchanged', () => {
    renderSurface(hostedMovementSession(false), { capabilities: CAPABILITIES });
    expect(screen.queryByTestId('movement-bands')).toBeNull();
    expect(screen.queryByTestId('networked-move-forecast')).toBeNull();
  });
});

describe('hosted move preview', () => {
  it('shows the chosen route as pending with its forecast, then sends the unchanged declaration', () => {
    const { mirror, send } = renderSurface(hostedMovementSession(), {
      capabilities: CAPABILITIES,
    });
    const to = freeNeighbour(mirror);
    fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));

    const arrow = screen.getByTestId('movement-arrow');
    expect(arrow).toHaveAttribute('data-unit-id', 'player-1');
    expect(arrow).toHaveAttribute('data-state', 'pending');
    expect(arrow).toHaveAttribute('data-to', coordToKey(to));

    expect(forecast).toHaveBeenCalledTimes(1);
    const call = forecast.mock.calls[0][0];
    expect(call.movementType).toBe(MovementType.Walk);
    expect(call.to).toEqual(to);
    expect(call.capability).toMatchObject(CAPABILITY);
    expect(call.validated).toMatchObject({ valid: true });
    expect(call.validated.path.length).toBeGreaterThan(0);

    // Real forecast: one hex walked on clear ground.
    const panel = screen.getByTestId('networked-move-forecast');
    expect(
      within(panel).getByTestId('networked-move-forecast-mode'),
    ).toHaveTextContent('Walk');
    expect(
      within(panel).getByTestId('networked-move-forecast-to-hit'),
    ).toHaveTextContent('+1');
    expect(
      within(panel).getByTestId('networked-move-forecast-evasion'),
    ).toHaveTextContent('0');
    expect(
      within(panel).getByTestId('networked-move-forecast-heat'),
    ).toHaveTextContent('+1');
    expect(
      within(panel).getByTestId('networked-move-forecast-mp'),
    ).toHaveTextContent('1');
    expect(
      within(panel).getByTestId('networked-move-forecast-no-checks'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'Movement mode' }), {
      target: { value: MovementType.Run },
    });
    expect(forecast.mock.calls.at(-1)![0].movementType).toBe(MovementType.Run);
    expect(
      screen.getByTestId('networked-move-forecast-to-hit'),
    ).toHaveTextContent('+2');
    expect(
      screen.getByTestId('networked-move-forecast-mode'),
    ).toHaveTextContent('Run');
    expect(screen.getByTestId('movement-arrow')).toHaveAttribute(
      'data-mode',
      'run',
    );

    fireEvent.click(screen.getByTestId('declare-movement-button'));
    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      unitId: 'player-1',
      to,
      movementType: MovementType.Run,
    });
  });

  it('reports a refused destination without blocking the declaration', () => {
    const { mirror, send } = renderSurface(hostedMovementSession(), {
      capabilities: CAPABILITIES,
    });
    const enemy = mirror.currentState.units['opponent-1'].position;
    fireEvent.click(screen.getByTestId(`hex-${enemy.q}-${enemy.r}`));
    expect(
      screen.getByTestId('networked-move-forecast-refused'),
    ).toBeInTheDocument();
    expect(forecast).not.toHaveBeenCalled();
    expect(screen.queryByTestId('movement-arrow')).toBeNull();
    fireEvent.click(screen.getByTestId('declare-movement-button'));
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('hosted jump planning', () => {
  const JETS: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };
  const modeOptions = () =>
    within(screen.getByRole('combobox', { name: 'Movement mode' }))
      .getAllByRole('option')
      .map((option) => option.textContent);
  const jumpTiles = () => screen.queryAllByTestId(/^jump-pattern-/);

  it('drops Jump and re-plans Walk once a jetless capability arrives', () => {
    const { mirror, send, supplyCapabilities } = renderSurface(
      hostedMovementSession(),
    );
    expect(modeOptions()).toContain('Jump');
    fireEvent.change(screen.getByRole('combobox', { name: 'Movement mode' }), {
      target: { value: MovementType.Jump },
    });
    const origin = mirror.currentState.units['player-1'].position;
    const to = hexNeighbors(origin).find((hex) =>
      Object.values(mirror.currentState.units).every(
        (unit) => coordToKey(unit.position) !== coordToKey(hex),
      ),
    )!;
    fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));

    supplyCapabilities(CAPABILITIES);

    expect(modeOptions()).not.toContain('Jump');
    expect(screen.getByRole('combobox', { name: 'Movement mode' })).toHaveValue(
      MovementType.Walk,
    );
    expect(forecast.mock.calls.at(-1)![0].movementType).toBe(MovementType.Walk);
    expect(
      screen.getByTestId('networked-move-forecast-mode'),
    ).toHaveTextContent('Walk');
    expect(jumpTiles()).toHaveLength(0);
    fireEvent.click(screen.getByTestId('declare-movement-button'));
    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      to,
      movementType: MovementType.Walk,
    });
  });

  it('shows legal jump destinations only while Jump is drafted, keeping walk and run contours', () => {
    renderSurface(hostedMovementSession(), {
      capabilities: new Map([
        ['player-1', JETS],
        ['opponent-1', CAPABILITY],
      ]),
    });
    expect(modeOptions()).toContain('Jump');
    expect(jumpTiles()).toHaveLength(0);
    const bands = () => screen.getByTestId('movement-bands');
    expect(
      within(bands()).getByTestId('movement-band-walk'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'Movement mode' }), {
      target: { value: MovementType.Jump },
    });
    expect(jumpTiles().length).toBeGreaterThan(0);
    expect(
      within(bands()).getByTestId('movement-band-walk'),
    ).toBeInTheDocument();
    expect(
      within(bands()).getByTestId('movement-band-run'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'Movement mode' }), {
      target: { value: MovementType.Walk },
    });
    expect(jumpTiles()).toHaveLength(0);
  });
});

describe('networkedMoverContext', () => {
  it('lets only units the viewer can see occupy the planning grid', () => {
    const authoritative = buildMirrorSession(hostedMovementSession().events)!;
    const enemy = authoritative.currentState.units['opponent-1'];
    const token = (fogStatus: IUnitToken['fogStatus']) =>
      ({
        unitId: 'opponent-1',
        side: GameSide.Opponent,
        position: enemy.position,
        fogStatus,
      }) as IUnitToken;
    const key = coordToKey(enemy.position);
    const seen = networkedMoverContext(
      authoritative,
      [token('visible')],
      GameSide.Player,
      CAPABILITIES,
    )!;
    const hidden = networkedMoverContext(
      authoritative,
      [token('hidden')],
      GameSide.Player,
      CAPABILITIES,
    )!;
    expect(seen.grid.hexes.get(key)?.occupantId).toBe('opponent-1');
    expect(hidden.grid.hexes.get(key)?.occupantId ?? null).toBeNull();
  });

  it('never invents movement for a unit with no supplied capability', () => {
    const mirror = buildMirrorSession(hostedMovementSession().events)!;
    expect(
      networkedMoverContext(
        mirror,
        [],
        GameSide.Player,
        new Map([['opponent-1', CAPABILITY]]),
      ),
    ).toBeNull();
  });
});

describe('NetworkedMoveForecast', () => {
  it('lists each queued piloting check with its target number when known', () => {
    render(
      <NetworkedMoveForecast
        movementType={MovementType.Run}
        preview={{
          kind: 'accepted',
          path: [
            { q: 0, r: 0 },
            { q: 1, r: 0 },
          ],
          mpCost: 2,
          budgetMp: CAPABILITY.runMP,
          reservedMp: 0,
          reservedLabel: '',
          forecast: {
            heatGenerated: 2,
            attackerToHitModifier: 2,
            evasion: 1,
            checks: [
              {
                reason: 'Entering rubble',
                hex: { q: 1, r: 0 },
                step: 1,
                targetNumber: 6,
                additionalModifier: 0,
              },
              {
                reason: 'Stuck in swamp',
                hex: { q: 1, r: 0 },
                step: 2,
                additionalModifier: 0,
              },
            ],
          },
        }}
      />,
    );
    const items = within(
      screen.getByRole('list', { name: 'Piloting checks' }),
    ).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Entering rubble at 1, 0 — needs 6+',
      'Stuck in swamp at 1, 0',
    ]);
    expect(
      screen.getByTestId('networked-move-forecast-evasion'),
    ).toHaveTextContent('+1');
  });

  it('says when no forecast could be built rather than showing numbers', () => {
    render(
      <NetworkedMoveForecast movementType={MovementType.Walk} preview={null} />,
    );
    expect(
      screen.getByTestId('networked-move-forecast-unavailable'),
    ).toHaveTextContent('Walk forecast unavailable');
    expect(screen.queryByTestId('networked-move-forecast-heat')).toBeNull();
  });
});

it('says a sprint leaves no attacks instead of an own to-hit penalty', () => {
  render(
    <NetworkedMoveForecast
      movementType={MovementType.Sprint}
      preview={
        {
          kind: 'accepted',
          mpCost: 6,
          budgetMp: 6,
          forecast: {
            heatGenerated: 3,
            attackerToHitModifier: 2,
            evasion: 1,
            checks: [],
          },
        } as unknown as NetworkedMovePreview
      }
    />,
  );
  expect(
    screen.getByTestId('networked-move-forecast-to-hit'),
  ).toHaveTextContent('No Attacks');
});
