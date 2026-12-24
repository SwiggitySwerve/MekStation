/**
 * Only these fixed, player-facing conflicts may cross the solo operation
 * boundary. A lower-level exception can contain private storage details.
 */
const messages = {
  changed: 'Campaign changed. Refresh readiness.',
  pending: 'Finish the pending deployment or apply its result first.',
  expired:
    'The contract offers have changed since this page was opened. Nothing was signed. Choose from the offers shown now.',
  deployment:
    'The deployment changed outside this campaign. Cancel and review it again.',
  launched: 'Only an unlaunched review can be cancelled',
  reserve:
    'Only a reserve pilot, or one whose own unit is destroyed, can take this unit',
  destroyed: 'This unit is destroyed. Choose another one.',
} as const;

export class SoloOperationConflict extends Error {
  constructor(reason: keyof typeof messages) {
    super(messages[reason]);
  }
}
