/**
 * useCommandPreview / buildCommandPreview — pure projection tests.
 *
 * Verifies the spec's `Command Preview Lifecycle` requirement:
 *   - Movement preview reads from the existing path/MP projection.
 *   - Attack preview surfaces the targetUnitId + to-hit when a target
 *     is selected.
 *   - Cancel (passing null command) clears the preview.
 */

import type {
  PhysicalAttackInvalidReason,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import {
  GamePhase,
  MovementType,
  RangeBracket,
  type IMovementRangeHex,
} from '@/types/gameplay';

import { buildMovementCommands } from '../commands/movementCommands';
import { buildPhysicalAttackCommands } from '../commands/physicalAttackCommands';
import { buildWeaponAttackCommands } from '../commands/weaponAttackCommands';
import { buildCommandPreview } from '../useCommandPreview';
import {
  makeCombatInfo,
  makeCtx,
  makePhysicalOption,
} from './tacticalCommandFixtures.test-helpers';

// tactical-movement-intent-composer removed the Walk verb; the movement command
// PREVIEW machinery (buildMovementPreview fires for any `category: 'movement'`
// command) is unchanged, so any remaining movement command exercises it. Evade
// is the surviving movement-category command in the dock.
const walk = buildMovementCommands().find((c) => c.id === 'movement.evade')!;
const fire = buildWeaponAttackCommands().find(
  (c) => c.id === 'weapon.fire-volley',
)!;
const punch = buildPhysicalAttackCommands().find(
  (c) => c.id === 'physical.punch',
)!;
const charge = buildPhysicalAttackCommands().find(
  (c) => c.id === 'physical.charge',
)!;

export {
  GamePhase,
  MovementType,
  RangeBracket,
  buildCommandPreview,
  charge,
  fire,
  makeCombatInfo,
  makeCtx,
  makePhysicalOption,
  punch,
  walk,
};

export type {
  IMovementRangeHex,
  PhysicalAttackInvalidReason,
  PhysicalAttackType,
};
