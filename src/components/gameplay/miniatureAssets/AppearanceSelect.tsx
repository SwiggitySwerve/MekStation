import React, { useMemo } from 'react';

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
    <div className="flex min-w-0 basis-full items-center gap-2">
      {asset && <ModelThumbnail asset={asset} className="size-16 shrink-0" />}
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
        <span>{label}</span>
        <select
          aria-label={label}
          className="bg-surface-base focus-visible:ring-tactical-primary border-border-theme text-text-theme-primary min-h-11 w-full min-w-0 truncate rounded-lg border pr-9 pl-2 text-sm focus-visible:ring-2"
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
                  : preferred?.name)}
            </option>
          )}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.mountTrial
                ? 'Weapon mount · ' + m.name
                : m.name +
                  (modelCredit(m).licenseCovers === 'changes'
                    ? ' · adapted from '
                    : ' · ') +
                  modelCredit(m).author}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
