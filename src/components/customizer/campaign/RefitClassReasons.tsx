import React from 'react';

import type { IRefitWork } from '@/lib/campaign/refit/refitWork';

import {
  refitClassLabel,
  refitClassMeaning,
  refitCostsQuality,
} from '@/lib/campaign/refit/refitClass';

const SHOWN_REASONS = 3;

/** The refit's class in words, its time and the changes that set the class. */
export function RefitClassReasons({
  work: { refitClass, reasons, hours },
}: {
  readonly work: IRefitWork;
}): React.ReactElement | null {
  if (!refitClass) return null;
  const why = reasons.filter((reason) => reason.refitClass === refitClass);
  const hidden = why.length - SHOWN_REASONS;
  return (
    <div
      className="text-text-theme-primary mt-0.5 text-xs"
      data-testid="campaign-refit-class"
    >
      <p>
        {refitClassLabel(refitClass)}: {refitClassMeaning(refitClass)}. It takes{' '}
        {hours} {hours === 1 ? 'hour' : 'hours'}.
        {refitCostsQuality(refitClass)
          ? ' The unit loses one quality level, because no refit kit is used.'
          : ''}
      </p>
      <ul className="text-text-theme-secondary list-disc pl-4">
        {why.slice(0, SHOWN_REASONS).map(({ text }) => (
          <li key={text}>{text}</li>
        ))}
        {hidden > 0 ? <li>And {hidden} more</li> : null}
      </ul>
    </div>
  );
}
