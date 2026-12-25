/**
 * TacticalActionDock — barrel for Wave 7.2 PR-D consumers.
 *
 * The dock dispatches through the single `useCommandRegistry`.
 * Downstream consumers reach for it from `GameplayLayout`.
 */

export { TacticalActionDock } from './TacticalActionDock';
export { ChoiceField } from './TacticalActionDock.gmFields';
export { GmValueEntry } from './TacticalActionDock.gmValueEntry';
export type {
  IGmTacticalCommandPreviewRequest,
  IGmTacticalInterventionApprovalResult,
  IGmTacticalInterventionSurface,
} from './TacticalActionDock.gmIntervention';

export { buildCommandRegistry } from './useCommandRegistry';

export { type ICommandPreviewInputs } from './useCommandPreview';

export { buildWeaponAttackCommands } from './commands/weaponAttackCommands';
