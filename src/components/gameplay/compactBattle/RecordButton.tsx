import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { battlePanelTrigger } from './useBattlePanels';

import { battleStyles as styles } from './battleStyles';

/**
 * Opens the record sheet of a unit. It stands beside the unit's name, and in
 * the team list where there is no room there. It is the same picture in both.
 */
export function RecordButton({
  unitName,
  open,
}: {
  readonly unitName: string;
  /** What opens the sheet: `battlePanelTrigger`, or only what a press does. */
  readonly open:
    | ReturnType<ReturnType<typeof battlePanelTrigger>>
    | { readonly onClick: () => void };
}): React.ReactElement {
  const label = `Inspect ${unitName}`;
  return (
    <button
      type="button"
      data-testid="compact-unit"
      title={label}
      className={styles.unitSheet}
      {...open}
      aria-label={label}
    >
      <RecordMark />
    </button>
  );
}

export function RecordMark(): React.ReactElement {
  return <AppIcon name="notebook" size="control" />;
}
