import React, { useId, useMemo } from 'react';

import { Select } from '@/components/ui';

import type { IMiniatureAsset } from './pack';

import { fittedBody } from '../miniatureSwaps/fittedBody';
import { availableModels, modelBody, stockModel, modelCredit } from './catalog';
import { liveStockBody } from './liveBody';
import {
  effectiveChoices,
  useEffectiveMiniatureChoices,
  useMiniatureChoices,
  useMountSwitch,
  setMiniatureChoice,
} from './preferences';
import undrawnWeapons from './undrawnWeapons.json';

const NO_CHOICES: ReadonlyMap<string, string> = new Map();

/** A body without guns is listed by what its model shows, not by its name in
 * the released manifest, "Unarmed body": the unit keeps its weapons, and the
 * Hatchetman's model keeps its hatchet. */
const modelName = (asset: IMiniatureAsset): string =>
  asset.unarmed ? 'No Guns Shown' : asset.name;

/** A print in the list: its name, who made it and, for a print after another
 * person's design, whose design. */
function optionName(asset: IMiniatureAsset): string {
  const { author, originalAuthor, licenseCovers, title } = modelCredit(asset);
  // The source title names the variant that distinguishes each alternate.
  const name = asset.automaticFor
    ? modelName(asset) + ' · ' + title
    : modelName(asset);
  const by = (licenseCovers === 'changes' ? 'adapted from ' : '') + author;
  return (
    name + ' · ' + by + (originalAuthor ? ', after ' + originalAuthor : '')
  );
}

export function AppearanceSelect({
  designId,
  onChange,
  shortNote,
  tonnage,
  unit,
}: {
  readonly designId: string;
  readonly tonnage?: number;
  /** Named to a screen reader where several units each have a picker. */
  readonly unit?: string;
  readonly onChange?: () => void;
  /** Said under the list instead of the two longer notes. */
  readonly shortNote?: string;
}): React.ReactElement | null {
  const choice = useMiniatureChoices().get(designId) ?? '';
  const shown = useEffectiveMiniatureChoices().get(designId);
  const showMounts = useMountSwitch();
  const select = useId();
  const note = useId();
  // What Automatic resolves to on this device, by the same rule battle uses.
  const automatic = useMemo(
    () => effectiveChoices(NO_CHOICES, showMounts),
    [showMounts],
  ).get(designId);
  const models = availableModels(designId, tonnage);
  if (!models.length) return null;
  const preferred = stockModel(designId);
  const mount = automatic ? stockModel(designId, automatic) : undefined;
  const live = liveStockBody(designId, undefined, tonnage);
  // Connection points are shared. A stock design can leave all of them empty.
  const armed =
    (live || fittedBody(designId, undefined, tonnage)) &&
    !modelBody(designId, tonnage)?.emptyRosterIds?.includes(designId) &&
    // TAG and C3 can be the only combat weapons. Neither has a gun model.
    !undrawnWeapons.includes(designId);
  const drawn = stockModel(designId, shown);
  // A print keeps the weapons it was sculpted with, whatever the design has.
  const fixed =
    drawn && !drawn.unarmed && !drawn.mountTrial && !(choice === '' && live);
  return (
    <div className="flex min-w-0 basis-full flex-col gap-1">
      <label
        htmlFor={select}
        className="text-text-theme-primary text-sm font-semibold"
      >
        Battle Miniature
      </label>
      <Select
        variant="compact"
        id={select}
        aria-label={'Battle Miniature' + (unit ? ' For ' + unit : '')}
        aria-describedby={note}
        className="min-w-0 max-[359px]:text-xs"
        value={choice}
        onChange={(event) => {
          setMiniatureChoice(designId, event.currentTarget.value);
          onChange?.();
        }}
      >
        {mount?.mountTrial ? (
          <option value="">
            {'Automatic · Fitted Weapons (' + mount.name + ')'}
          </option>
        ) : (
          <option value="">
            {'Automatic · ' +
              (armed ? 'Stock Weapons' : preferred && modelName(preferred))}
          </option>
        )}
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.mountTrial ? 'Weapon Mount · ' + m.name : optionName(m)}
          </option>
        ))}
      </Select>
      <p id={note} className="text-text-theme-secondary text-sm">
        {shortNote ??
          (fixed
            ? 'Changing equipment won’t change the weapons on this miniature.'
            : 'Appearance only. Equipment stays the same.')}
      </p>
    </div>
  );
}
