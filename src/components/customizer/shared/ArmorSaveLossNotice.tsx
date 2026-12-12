import type { ReactElement } from 'react';

import type {
  IArmorSaveLoss,
  IReadOnlyArmor,
} from '@/services/units/unitLoaderService/armorSaveLoss';

/** Shared by the existing editor diagnostics and every targeted save dialog. */
export function ArmorSaveLossNotice({
  loss,
  kept,
}: {
  readonly loss?: IArmorSaveLoss;
  readonly kept?: IReadOnlyArmor;
}): ReactElement | null {
  const armor = loss ?? kept;
  if (!armor) return null;
  return (
    <section
      role="note"
      aria-label={
        loss
          ? 'Armor configuration lost on save'
          : 'Source armor kept read-only'
      }
      className="border-border-theme bg-surface-base text-text-theme-primary shrink-0 border-b p-3 text-sm"
    >
      <h3 className="font-medium">
        {loss ? 'Armor configuration loss (1)' : 'Source armor kept read-only'}
      </h3>
      <p>
        {loss?.message ??
          `The editor shows Standard armor. Saving keeps ${armor.sourceType} unless you change the armor type.`}
      </p>
      <p className="text-text-theme-secondary mt-1">
        {loss?.consequence ??
          'Displayed weight and BV may differ from the original.'}
      </p>
      {!!armor.locations.length && (
        <>
          <p className="mt-1">
            {loss
              ? 'Armor types that will be lost'
              : 'Original armor types by location'}
          </p>
          <ul
            aria-label={
              loss ? 'Armor types lost by location' : 'Source armor by location'
            }
            className="list-disc pl-5"
          >
            {armor.locations.map(({ location, type }) => (
              <li key={location}>
                {location}: {type}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
