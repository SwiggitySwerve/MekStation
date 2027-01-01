/** A launch button and, beside it, why it is off or how the battle opens. */
import React, { useId } from 'react';

import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import {
  heightWarningOf,
  sightText,
} from '@/components/gameplay/mapPicker/openingWords';
import { Button } from '@/components/ui';

export function LaunchRow({
  label,
  variant = 'primary',
  reason,
  reasonTestId,
  opening,
  isBusy = false,
  onLaunch,
  'data-testid': testId,
}: {
  readonly label: string;
  readonly variant?: 'primary' | 'secondary';
  /** Turns the button off. */
  readonly reason?: string;
  readonly reasonTestId?: string;
  /** The figures of the opening, where the player may know them. */
  readonly opening?: IOpeningFigures;
  /** The launch is on its way. */
  readonly isBusy?: boolean;
  readonly onLaunch: () => void;
  readonly 'data-testid'?: string;
}): React.ReactElement {
  const id = useId();
  const said =
    reason ??
    (opening && [...heightWarningOf(opening), sightText(opening)].join(' '));
  return (
    <>
      {said && (
        <p
          id={id}
          role={reason ? 'status' : undefined}
          data-testid={reason ? reasonTestId : 'opening-figures'}
          className="text-text-theme-secondary min-w-0 flex-1 text-sm"
        >
          {said}
        </p>
      )}
      <Button
        type="button"
        variant={variant}
        className="ml-auto shrink-0 whitespace-nowrap"
        disabled={!!reason || isBusy}
        aria-describedby={said ? id : undefined}
        data-testid={testId}
        onClick={onLaunch}
      >
        {isBusy ? 'Launching…' : label}
      </Button>
    </>
  );
}
