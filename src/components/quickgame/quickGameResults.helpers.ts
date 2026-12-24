/**
 * Quick Game Results Helpers
 * Constants and types for the results display.
 */

export type ResultsTab = 'summary' | 'units' | 'damage' | 'timeline' | 'replay';

export const RESULTS_TABS: readonly { id: ResultsTab; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'units', label: 'Units' },
  { id: 'damage', label: 'Damage' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'replay', label: 'Replay' },
];
