/**
 * TacticalActionDock — component test.
 *
 * Verifies the dock renders commands grouped by category, marks
 * disabled commands as disabled with an accessible reason, dispatches
 * actionId through onAction, and routes requiresConfirmation through
 * the confirm gate.
 */

import { fireEvent, render, screen } from '@testing-library/react';

import {
  GamePhase,
  MovementType,
  RangeBracket,
  type ICombatRangeHex,
  type IMovementRangeHex,
} from '@/types/gameplay';

import { TacticalActionDock } from '../TacticalActionDock';
import {
  makeCombatInfo as baseCombatInfo,
  makeCtx,
  makePhysicalOption,
} from './tacticalCommandFixtures.test-helpers';

/** The dock's shot: medium range with a to-hit number of its own. */
function makeCombatInfo(
  overrides: Partial<ICombatRangeHex> = {},
): ICombatRangeHex {
  return baseCombatInfo({ toHitNumber: 8, ...overrides }, RangeBracket.Medium);
}

function makeMovementInfo(
  overrides: Partial<IMovementRangeHex> = {},
): IMovementRangeHex {
  return {
    hex: { q: 4, r: 0 },
    mpCost: 6,
    terrainCost: 1,
    turningCost: 1,
    elevationDelta: 2,
    elevationCost: 2,
    heatGenerated: 2,
    movementMode: 'walk',
    reachable: false,
    movementType: MovementType.Run,
    blockedReason: 'Destination is blocked by terrain',
    movementInvalidReason: 'InsufficientMP',
    movementInvalidDetails: 'Destination is blocked by terrain',
    ...overrides,
  };
}

export {
  GamePhase,
  MovementType,
  TacticalActionDock,
  fireEvent,
  makeCombatInfo,
  makeCtx,
  makeMovementInfo,
  makePhysicalOption,
  render,
  screen,
};
