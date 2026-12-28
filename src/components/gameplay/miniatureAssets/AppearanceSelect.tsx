import React, { useId, useMemo } from 'react';

import type { IMiniatureAsset, IMiniatureCredit } from './pack';

import { availableModels, stockModel, modelCredit } from './catalog';
import { liveStockBody } from './liveBody';
import { ModelThumbnail } from './ModelThumbnail';
import {
  effectiveChoices,
  useEffectiveMiniatureChoices,
  useMiniatureChoices,
  useMountSwitch,
  setMiniatureChoice,
} from './preferences';

const NO_CHOICES: ReadonlyMap<string, string> = new Map();

/** A body without guns is listed by what its model shows, not by its name in
 * the released manifest, "Unarmed body": the unit keeps its weapons, and the
 * Hatchetman's model keeps its hatchet. */
const modelName = (asset: IMiniatureAsset): string =>
  asset.unarmed ? 'No guns shown' : asset.name;

/** A print in the list: its name, who made it and, for a print after another
 * person's design, whose design. */
function optionName(
  name: string,
  { author, originalAuthor, licenseCovers }: IMiniatureCredit,
): string {
  const by = (licenseCovers === 'changes' ? 'adapted from ' : '') + author;
  return (
    name + ' · ' + by + (originalAuthor ? ', after ' + originalAuthor : '')
  );
}

export function AppearanceSelect({
  designId,
  onChange,
  preview,
  tonnage,
  label = 'Battle miniature',
}: {
  readonly designId: string;
  readonly preview?: boolean;
  readonly tonnage?: number;
  readonly label?: string;
  readonly onChange?: () => void;
}): React.ReactElement | null {
  const choice = useMiniatureChoices().get(designId) ?? '';
  const shown = useEffectiveMiniatureChoices().get(designId);
  const showMounts = useMountSwitch();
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
  const asset = preview && stockModel(designId, shown);
  return (
    <div className="flex min-w-0 basis-full flex-wrap items-center gap-2">
      {asset && <ModelThumbnail asset={asset} className="size-16 shrink-0" />}
      {/* Below the thumbnail when beside it the choice would be cut off. */}
      <div className="flex min-w-0 grow basis-56 flex-col gap-1 text-xs">
        <label className="flex min-w-0 flex-col gap-1">
          <span>{label}</span>
          <select
            aria-label={label}
            aria-describedby={note}
            className="bg-surface-base focus-visible:ring-tactical-primary border-border-theme text-text-theme-primary min-h-11 w-full min-w-0 truncate rounded-lg border pr-9 pl-2 text-sm focus-visible:ring-2 max-[359px]:text-xs"
            value={choice}
            onChange={(event) => {
              setMiniatureChoice(designId, event.currentTarget.value);
              onChange?.();
            }}
          >
            {mount?.mountTrial ? (
              <option value="">
                {'Automatic · Fitted weapons (' + mount.name + ')'}
              </option>
            ) : (
              <option value="">
                {'Automatic · ' +
                  (liveStockBody(designId, undefined, tonnage)
                    ? 'Stock Weapons'
                    : preferred && modelName(preferred))}
              </option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.mountTrial
                  ? 'Weapon mount · ' + m.name
                  : optionName(modelName(m), modelCredit(m))}
              </option>
            ))}
          </select>
        </label>
        <p id={note} className="text-text-theme-muted">
          Appearance only. Equipment stays the same.
        </p>
      </div>
    </div>
  );
}
