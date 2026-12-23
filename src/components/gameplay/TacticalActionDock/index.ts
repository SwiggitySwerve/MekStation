/**
 * TacticalActionDock — barrel for Wave 7.2 PR-D consumers.
 *
 * The dock dispatches through the single `useCommandRegistry`.
 * Downstream consumers reach for it from `GameplayLayout`.
 */

export {
  TacticalActionDock,
  type TacticalActionDockProps,
} from './TacticalActionDock';
export type {
  IGmPreviewState,
  IGmTacticalCommandPreviewRequest,
  IGmTacticalInterventionApprovalResult,
  IGmTacticalInterventionSurface,
} from './TacticalActionDock.gmIntervention';

export {
  CommandTooltip,
  CommandDetailPane,
  type CommandTooltipProps,
} from './CommandTooltip';

export {
  useCommandRegistry,
  buildCommandRegistry,
  filterCommandsForFriendlyToken,
  filterCommandsForEnemyToken,
  filterCommandsForHex,
  groupCommandsByCategory,
} from './useCommandRegistry';

export {
  useCommandPreview,
  buildCommandPreview,
  type ICommandPreviewInputs,
} from './useCommandPreview';

export { buildMovementCommands } from './commands/movementCommands';
export { buildFacingCommands } from './commands/facingCommands';
export { buildWeaponAttackCommands } from './commands/weaponAttackCommands';
export { buildPhysicalAttackCommands } from './commands/physicalAttackCommands';
export { buildHeatEndCommands } from './commands/heatEndCommands';
export { buildUtilityCommands } from './commands/utilityCommands';
export { buildGmReferralCommands } from './commands/gmReferralCommands';
