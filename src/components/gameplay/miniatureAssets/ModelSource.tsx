/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import React from 'react';

import type { IMiniatureAsset } from './pack';

import { modelCredit } from './catalog';
import { assetUrl, licenseLabel } from './pack';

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
  return (
    <div className="text-tactical-text-secondary text-xs leading-relaxed">
      <div className="flex flex-wrap items-center gap-x-3">
        <span>
          {asset.mountTrial
            ? 'Weapon mount'
            : asset.designId === designId
              ? 'Model code match'
              : 'Shared chassis'}{' '}
          · {asset.name}
        </span>
        <a
          className={link}
          href={credit.listing}
          target="_blank"
          rel="noreferrer"
        >
          {credit.author}
        </a>
        <a
          className={link}
          href={credit.license}
          target="_blank"
          rel="noreferrer"
        >
          {licenseLabel(credit.license)}
        </a>
        {!assembled && (
          <>
            <a className={link} href={assetUrl(asset, 'board')} download>
              Board GLB
            </a>
            <a className={link} href={assetUrl(asset, 'studio')} download>
              Studio GLB
            </a>
          </>
        )}
      </div>
      {asset.mountTrial ? (
        <>
          <p>
            MekStation fitted this design’s weapons to the artist’s model. The
            rest of the sculpt is unchanged.
            {assembled
              ? ' This model is assembled in the app from shared parts.'
              : ''}{' '}
            To show the original for this design on this device, choose it under
            Battle miniature.
          </p>
          {credit.note && (
            <details>
              <summary className="min-h-11 cursor-pointer py-3">
                Source notes
              </summary>
              {credit.note}
            </details>
          )}
        </>
      ) : (
        <p>
          Adapted from the artist’s STL. The sculpt has fixed weapons. Choose a
          stock item or Internals to inspect the fitted equipment. Your
          miniature choice applies to this design on this device.
        </p>
      )}
    </div>
  );
}
