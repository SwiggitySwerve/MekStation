import React from 'react';

import { useMediaQuery } from '@/utils/responsive';

import type { IMiniatureAsset } from './pack';

import { modelCredit } from './catalog';
import { CreditLine } from './CreditLine';
import { assetUrl } from './pack';

const link =
  'text-tactical-primary inline-flex min-h-9 items-center underline underline-offset-4';
export function ModelSource({
  asset,
  designId,
}: {
  readonly asset: IMiniatureAsset;
  readonly designId: string;
}): React.ReactElement {
  const credit = modelCredit(asset);
  const assembled = Boolean(asset.mountTrial?.parts);
  const phone = useMediaQuery('(max-width: 639px)');
  // An adaptation's source states terms of its own, so its note is open from
  // the start. A phone has no room for it and keeps it closed, under the
  // credit line which names the licence for the changes only.
  const notes = credit.note && (
    <details open={credit.licenseCovers === 'changes' && !phone}>
      <summary className="min-h-11 cursor-pointer py-3">Source notes</summary>
      {credit.note}
    </details>
  );
  return (
    <div className="text-tactical-text-secondary text-xs leading-relaxed">
      <div className="flex flex-wrap items-center gap-x-3">
        <span>
          {asset.mountTrial
            ? 'Weapon mount'
            : asset.designId === designId
              ? 'Model code match'
              : 'Shared chassis'}
          {/* The picker above already says what an unarmed body shows. */}
          {!asset.unarmed && ' · ' + asset.name}
        </span>
        <CreditLine credit={credit} />
      </div>
      {!assembled && (
        <div className="flex flex-wrap gap-x-4">
          <a className={link} href={assetUrl(asset, 'board')} download>
            Board GLB
          </a>
          <a className={link} href={assetUrl(asset, 'studio')} download>
            Studio GLB
          </a>
        </div>
      )}
      {asset.mountTrial ? (
        <>
          <p>
            MekStation fitted this design’s weapons to the artist’s model. The
            rest of the sculpt is unchanged.
            {assembled
              ? ' This model is assembled in the app from shared parts.'
              : ''}{' '}
            To show the original for this design on this device, choose it under
            Battle Miniature.
          </p>
          {notes}
        </>
      ) : (
        <>
          <p>
            {!asset.unarmed &&
              'Adapted from the artist’s STL. The sculpt has fixed weapons. '}
            Choose a stock item or Internals to see the fitted equipment. Your
            choice applies to this design on this device.
          </p>
          {notes}
        </>
      )}
    </div>
  );
}
