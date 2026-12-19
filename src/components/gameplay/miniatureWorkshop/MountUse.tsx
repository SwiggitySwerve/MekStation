/**
 * Applies one previewed weapon mount to its stock design, or returns that
 * design to Automatic. Browsing never writes a preference; only these
 * controls do.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import React from 'react';

import type { IMiniatureAsset } from '../miniatureAssets/pack';

import { stockModel } from '../miniatureAssets/catalog';
import {
  setMiniatureChoice,
  useEffectiveMiniatureChoices,
  useMiniatureChoices,
} from '../miniatureAssets/preferences';

const action =
  'border-tactical-border text-tactical-text hover:bg-tactical-surface-raised focus-visible:ring-tactical-primary inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium focus-visible:ring-2';

function battleStatus(
  designId: string,
  mount: IMiniatureAsset,
  choice: string | undefined,
  shown: string | undefined,
): string {
  if (choice === mount.id)
    return 'In battle: this weapon mount, chosen for this design.';
  if (choice === 'fitted')
    return 'In battle: fitted equipment, chosen for this design.';
  const asset = stockModel(designId, shown);
  if (choice)
    return (
      'In battle: ' +
      (choice === mount.mountTrial?.baseId
        ? 'the original print (' + asset?.name + ')'
        : asset?.name) +
      ', chosen for this design.'
    );
  return shown === mount.id
    ? 'In battle: Automatic, which shows this weapon mount while Show Fitted Weapon Mounts is on.'
    : 'In battle: Automatic, which shows ' + asset?.name + '.';
}

export function MountUse({
  designId,
  designName,
  mount,
}: {
  readonly designId: string;
  /** Chassis and model code, for the group's accessible name. */
  readonly designName: string;
  readonly mount: IMiniatureAsset;
}): React.ReactElement {
  const choice = useMiniatureChoices().get(designId);
  const shown = useEffectiveMiniatureChoices().get(designId);
  return (
    <div
      role="group"
      aria-label={'Battle appearance for ' + designName}
      className="border-tactical-border flex flex-wrap items-center gap-2 rounded-xl border p-2"
    >
      <p
        aria-live="polite"
        className="text-tactical-text-secondary min-w-0 flex-1 basis-48 text-sm leading-relaxed"
      >
        {battleStatus(designId, mount, choice, shown)}
      </p>
      <button
        type="button"
        className={action}
        onClick={() => setMiniatureChoice(designId, mount.id)}
      >
        Use in Battle
      </button>
      <button
        type="button"
        className={action}
        onClick={() => setMiniatureChoice(designId, '')}
      >
        Use Automatic
      </button>
    </div>
  );
}
