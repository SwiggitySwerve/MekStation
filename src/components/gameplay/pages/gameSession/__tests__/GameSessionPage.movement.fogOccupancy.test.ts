/**
 * The interactive player's movement envelope and hover must not reveal a
 * unit fog hides from them. The preview grid carries only the occupants the
 * viewer may see (`isUnitHiddenFromViewer`, the rule behind every token's
 * `fogStatus`); a visible enemy still shapes the envelope. Authoritative
 * movement validation is untouched and keeps every occupant.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react';

import type { IGameSession, IMovementRangeHex } from '@/types/gameplay';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { Facing, GamePhase, GameSide, LockState } from '@/types/gameplay';

import { useGameMovementPlanning } from '../GameSessionPage.movement';
import { buildMovementPlanningHookFixture } from '../GameSessionPage.movement.test-helpers';

const ENEMY_HEX = { q: 1, r: 1 };

function withEnemy(
  base: IGameSession,
  options: { readonly fogOfWar: boolean; readonly playerSensorRange?: number },
): IGameSession {
  const player = base.currentState.units['unit-a'];
  const enemy: IGameSession['currentState']['units'][string] = {
    ...player,
    id: 'enemy-1',
    side: GameSide.Opponent,
    position: ENEMY_HEX,
    facing: Facing.North,
    lockState: LockState.Planning,
  };
  return {
    ...base,
    config: { ...base.config, fogOfWar: options.fogOfWar },
    units: [
      ...base.units,
      {
        id: 'enemy-1',
        name: 'Hidden Enemy',
        side: GameSide.Opponent,
        unitRef: 'enemy-ref',
        pilotRef: 'pilot-e',
        gunnery: 4,
        piloting: 5,
      },
    ],
    currentState: {
      ...base.currentState,
      units: {
        'unit-a':
          options.playerSensorRange === undefined
            ? player
            : ({
                ...player,
                sensorRange: options.playerSensorRange,
              } as typeof player),
        'enemy-1': enemy,
      },
    },
  };
}

function envelopeFor(session: IGameSession | null, base = fixture()) {
  const { result } = renderHook(() =>
    useGameMovementPlanning({
      session: session ?? base.session,
      interactiveSession: base.interactiveSession,
      selectedUnitId: 'unit-a',
      phase: GamePhase.Movement,
      handleInteractiveHexClick: () => undefined,
    }),
  );
  return {
    composerActive: result.current.composerActive,
    range: result.current.resolveMovementHover(null).movementRange,
    enemyHover: result.current.resolveMovementHover(ENEMY_HEX),
  };
}

function fixture() {
  return buildMovementPlanningHookFixture();
}

function summarize(range: readonly IMovementRangeHex[]): string[] {
  return range
    .map(
      (entry) =>
        `${entry.hex.q},${entry.hex.r}:${entry.reachable ? 'R' : 'U'}:${entry.mpCost}:${entry.movementType ?? ''}`,
    )
    .sort();
}

describe('interactive movement envelope under fog of war', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  it('does not reveal a hidden enemy through envelope shading or hover', () => {
    const base = fixture();
    const baseline = envelopeFor(
      { ...base.session, config: { ...base.session.config, fogOfWar: true } },
      base,
    );
    // Sensor range 1 against an enemy two hexes away: fog hides it.
    const hidden = envelopeFor(
      withEnemy(base.session, { fogOfWar: true, playerSensorRange: 1 }),
      base,
    );

    expect(hidden.composerActive).toBe(true);
    expect(baseline.range.length).toBeGreaterThan(0);
    expect(summarize(hidden.range)).toEqual(summarize(baseline.range));
    expect(hidden.enemyHover.hoverUnreachable).toBe(
      baseline.enemyHover.hoverUnreachable,
    );
    expect(hidden.enemyHover.hoverMpCost).toBe(baseline.enemyHover.hoverMpCost);
  });

  it('still lets a visible enemy shape the envelope', () => {
    const base = fixture();
    const baseline = envelopeFor(
      { ...base.session, config: { ...base.session.config, fogOfWar: true } },
      base,
    );
    // Default sensor range: the enemy two hexes away is visible.
    const visible = envelopeFor(
      withEnemy(base.session, { fogOfWar: true }),
      base,
    );

    expect(summarize(visible.range)).not.toEqual(summarize(baseline.range));
  });

  it('keeps every occupant when fog of war is off', () => {
    const base = fixture();
    const baseline = envelopeFor(base.session, base);
    const fogOff = envelopeFor(
      withEnemy(base.session, { fogOfWar: false, playerSensorRange: 1 }),
      base,
    );

    expect(summarize(fogOff.range)).not.toEqual(summarize(baseline.range));
  });
});
