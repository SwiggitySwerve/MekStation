/**
 * Only these fixed, player-facing conflicts may cross the solo operation
 * boundary. A lower-level exception can contain private storage details.
 */
const messages = {
  changed: 'Campaign changed. Refresh readiness.',
  pending: 'Finish the pending deployment or apply its result first.',
  expired:
    'The contract offers have changed since this page was opened. Nothing was signed. Choose from the offers shown now.',
  scenario:
    'The battle has changed since this review. Check it as it is now, then launch.',
  roster:
    'The roster or a force has changed since this review. Check it as it is now, then launch.',
  launched: 'Only an unlaunched review can be cancelled',
  reserve:
    'Only a reserve pilot, or one whose own unit is destroyed, can take this unit',
  medical:
    'This campaign is from before doctors worked on the days of an order, so it cannot use Alternate Medical.',
  destroyed: 'This unit is destroyed. Choose another one.',
} as const;

export class SoloOperationConflict extends Error {
  constructor(reason: keyof typeof messages) {
    super(messages[reason]);
  }
}
