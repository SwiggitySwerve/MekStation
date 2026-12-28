import React from 'react';

import type { IMiniatureCredit } from './pack';

import { licenseLabel } from './pack';

const link =
  'text-tactical-primary inline-flex min-h-9 items-center underline underline-offset-4';

/** A model's title, author and licence, the same wherever a model is shown.
 * The licence of an adaptation is named for MekStation's changes only. */
export function CreditLine({
  credit,
}: {
  readonly credit: IMiniatureCredit;
}): React.ReactElement {
  return (
    <>
      <span>{credit.title}</span>
      <a
        className={link}
        href={credit.listing}
        target="_blank"
        rel="noreferrer"
      >
        {credit.author}
      </a>
      {credit.originalAuthor && (
        <span>after a design by {credit.originalAuthor}</span>
      )}
      <a
        className={link}
        href={credit.license}
        target="_blank"
        rel="noreferrer"
      >
        {licenseLabel(credit.license)}
        {credit.licenseCovers === 'changes' ? ' for MekStation’s changes' : ''}
      </a>
    </>
  );
}
