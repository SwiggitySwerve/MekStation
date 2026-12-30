import React from 'react';

import { MountSwitch } from '@/components/gameplay/miniatureAssets/MountSwitch';
import { AppIcon, Button, Disclosure, pressedTint } from '@/components/ui';

const extraFilters = {
  mounts: 'Weapon Mounts',
  studies: 'Voxel Studies',
} as const;

export type WorkshopFilter = 'all' | 'models' | keyof typeof extraFilters;

export function WorkshopFilters({
  filter,
  onChange,
}: {
  readonly filter: WorkshopFilter;
  readonly onChange: (filter: WorkshopFilter) => void;
}): React.ReactElement {
  const modelsOnly = filter === 'models';
  const toggleFilter = (mode: WorkshopFilter) =>
    onChange(filter === mode ? 'all' : mode);
  return (
    <>
      <Button
        type="button"
        aria-pressed={modelsOnly}
        onClick={() => toggleFilter('models')}
        className={pressedTint}
      >
        <AppIcon name="filter" size="inline" /> 3D Only
        <span aria-hidden="true" className="min-w-[2ch] font-semibold">
          {modelsOnly ? 'On' : 'Off'}
        </span>
      </Button>
      <Disclosure
        frame="box"
        className="open:basis-full"
        title={
          <>
            <span>More Filters</span>
            {(filter === 'mounts' || filter === 'studies') && (
              <span className="text-tactical-primary [[open]>summary>&]:hidden">
                {extraFilters[filter]}
              </span>
            )}
          </>
        }
      >
        <div className="flex flex-wrap gap-2">
          {(['mounts', 'studies'] as const).map((mode) => (
            <Button
              key={mode}
              type="button"
              aria-pressed={filter === mode}
              onClick={() => toggleFilter(mode)}
              className={pressedTint}
            >
              {extraFilters[mode]}
            </Button>
          ))}
        </div>
        <MountSwitch className="border-edge-box mt-3 border-t pt-1" />
      </Disclosure>
    </>
  );
}
