/**
 * The blast-radius body of the rewind dialog.
 *
 * Split from the dialog so the confirm-in-flight state can live next to
 * the buttons without pushing that file over the presentational cap.
 */

import React from 'react';

import type { GmRewindPreviewOutcome } from './gmRewindPreviewPhrasing';

import { describeRewindBlastRadius } from './gmRewindPreviewPhrasing';

export function RewindPreviewBody({
  descriptionId,
  outcome,
  place,
}: {
  readonly descriptionId: string;
  readonly place: string;
  readonly outcome: Extract<GmRewindPreviewOutcome, { kind: 'preview' }>;
}): React.ReactElement {
  const radius = describeRewindBlastRadius(outcome, place);
  return (
    <div
      id={descriptionId}
      data-testid="gm-rewind-preview-blast-radius"
      className="text-text-theme-secondary mt-2 text-xs"
    >
      <p>{radius.summary}</p>
      {radius.artifactLines.length > 0 && (
        <ul className="mt-2 list-disc pl-5">
          {radius.artifactLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <p className="text-text-theme-muted mt-2">
        Nothing has been changed yet.
      </p>
    </div>
  );
}
