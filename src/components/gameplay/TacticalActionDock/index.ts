/**
 * TacticalActionDock — barrel for Wave 7.2 PR-D consumers.
 *
 * The dock dispatches through the single `useCommandRegistry`.
 * Downstream consumers reach for it from `GameplayLayout`.
 */

export { TacticalActionDock } from './TacticalActionDock';
export { ChoiceField } from './TacticalActionDock.gmFields';
export { useFormInView } from './useFormInView';
export { GmValueEntry } from './TacticalActionDock.gmValueEntry';
export {
  currentValueCorrection,
  plannedCorrection,
} from './gmPlannedCorrection';
export type {
  IGmTacticalCommandPreviewRequest,
  IGmTacticalInterventionApprovalResult,
  IGmTacticalInterventionSurface,
} from './TacticalActionDock.gmIntervention';

export { type ICommandPreviewInputs } from './useCommandPreview';
