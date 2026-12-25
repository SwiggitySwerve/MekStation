import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import {
  MOUNT_LOCATIONS,
  type QuirkDetailKind,
} from '@/utils/serialization/quirkDetail';

/** The field a quirk with a detail shows under the picker. */
export function QuirkDetailFields({
  kind,
  years,
  locations,
  error,
  onYears,
  onLocations,
}: {
  readonly kind: QuirkDetailKind;
  readonly years: string;
  readonly locations: readonly string[];
  readonly error?: string;
  readonly onYears: (years: string) => void;
  readonly onLocations: (locations: readonly string[]) => void;
}): React.ReactElement {
  if (kind === 'years')
    return (
      <Input
        variant="compact"
        label="Years"
        description="The year production stopped. Add later years it restarted or stopped again, for example 2950, 3146."
        inputMode="numeric"
        value={years}
        error={error}
        onChange={(event) => onYears(event.target.value)}
      />
    );
  return (
    <fieldset className="min-w-0">
      <legend className="text-text-theme-secondary mb-1 text-sm">
        Mount Locations
      </legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {MOUNT_LOCATIONS.map(([code, name]) => (
          <Checkbox
            key={code}
            label={name}
            checked={locations.includes(code)}
            onChange={(checked) =>
              onLocations(
                checked
                  ? [...locations, code]
                  : locations.filter((other) => other !== code),
              )
            }
          />
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-400">
          {error}
        </p>
      )}
    </fieldset>
  );
}
