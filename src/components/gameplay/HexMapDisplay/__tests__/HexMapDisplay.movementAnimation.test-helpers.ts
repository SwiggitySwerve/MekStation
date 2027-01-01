import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';

import type { IGameEvent, IUnitToken, IWeaponStatus } from '@/types/gameplay';

import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
  TokenUnitType,
  VehicleMotionType,
} from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { HexMapDisplay } from '../HexMapDisplay';
import { makeMapToken as makeToken } from './mapTokens.test-helpers';

function makeEvent(
  type: GameEventType,
  payload: IGameEvent['payload'],
  sequence = 1,
): IGameEvent {
  return {
    id: `${type}-${sequence}`,
    gameId: 'game',
    sequence,
    timestamp: `2026-04-29T00:00:0${sequence}.000Z`,
    type,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload,
  };
}

function makeWeapon(overrides: Partial<IWeaponStatus> = {}): IWeaponStatus {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    location: 'center_torso',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
    ...overrides,
  };
}

/** Empties the animation queue around every case of the enclosing describe. */
function resetAnimationQueueAroundEach(): void {
  const reset = (): void => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
  };
  beforeEach(reset);
  afterEach(reset);
}

/**
 * A hit that destroys the target, on a map already showing the battle. The
 * shot must arrive after the battle opens, or no trace is drawn.
 */
function renderDelayedKillShot(targetName = 'Unit'): void {
  const attacker = makeToken({
    unitId: 'attacker',
    position: { q: 0, r: 0 },
  });
  const target = makeToken({
    unitId: 'target',
    name: targetName,
    side: GameSide.Opponent,
    position: { q: 1, r: 0 },
  });
  const events = [
    makeEvent(
      GameEventType.AttackResolved,
      {
        attackerId: 'attacker',
        targetId: 'target',
        weaponId: 'medium-laser',
        roll: 9,
        toHitNumber: 7,
        hit: true,
        damage: 5,
        location: 'centerTorso',
        visualCategory: 'laser',
        visualSubtype: 'medium-laser',
        projectileCount: 1,
      },
      1,
    ),
    makeEvent(
      GameEventType.UnitDestroyed,
      {
        unitId: 'target',
        cause: 'damage',
        killerUnitId: 'attacker',
      },
      2,
    ),
  ];
  const map = (log: readonly IGameEvent[]) =>
    createElement(HexMapDisplay, {
      mapId: 'map-1',
      size: hexagonOf(1),
      tokens: [attacker, target],
      events: log,
      selectedHex: null,
    });
  const start = makeEvent(
    GameEventType.GameStarted,
    { firstSide: GameSide.Player },
    0,
  );
  const { rerender } = render(map([start]));
  rerender(map([start, ...events]));
}

export {
  renderDelayedKillShot,
  resetAnimationQueueAroundEach,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  HexMapDisplay,
  MovementType,
  TerrainType,
  TokenUnitType,
  VehicleMotionType,
  act,
  fireEvent,
  hexToPixel,
  makeEvent,
  makeToken,
  makeWeapon,
  render,
  screen,
  useAnimationQueue,
};

export type { IGameEvent, IUnitToken, IWeaponStatus };
