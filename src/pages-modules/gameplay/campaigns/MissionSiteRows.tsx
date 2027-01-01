/** What is fixed about the ground of a contract battle, and its climate. */
import type { ISiteOption } from '@/types/battlefield/SiteOptions';
import type {
  ISiteProfile,
  SiteClimate,
} from '@/types/battlefield/SiteProfile';

import { ReasonSelect } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { titleWords } from '@/utils/formatting/titleWords';
import {
  LANDFORM_WORDS,
  SETTLEMENT_WORDS,
  WATER_WORDS,
} from '@/utils/gameplay/battlefield/siteWords';

/** "Frozen, -32 °C" */
export const climateWords = ({
  climate,
  celsius,
}: Pick<ISiteProfile, 'climate' | 'celsius'>): string =>
  `${titleWords(climate)}, ${Math.round(celsius)} °C`;

/** Values the contract fixed: text, with a padlock where a control would be. */
function LockedRows({
  rows,
}: {
  readonly rows: readonly (readonly [label: string, value: string])[];
}): React.ReactElement {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-text-theme-secondary text-xs">{label}</dt>
          <dd className="text-text-theme-primary flex items-center gap-2 [overflow-wrap:anywhere]">
            <AppIcon
              name="lock"
              size="inline"
              label="Locked"
              className="text-text-theme-secondary shrink-0"
            />
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function MissionSiteRows({
  planet,
  profile,
  mapNumber,
  climates,
  disabled,
  onClimate,
}: {
  readonly planet: string | undefined;
  /** Absent where the battle is not on the ground of its site. */
  readonly profile?: ISiteProfile;
  /** Absent where there is no map of the site. */
  readonly mapNumber?: number;
  /** More than one where the reader may choose. */
  readonly climates: readonly ISiteOption<SiteClimate>[];
  readonly disabled: boolean;
  readonly onClimate: (climate: SiteClimate) => void;
}): React.ReactElement {
  const choosable = profile && climates.length > 1;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-text-theme-secondary text-sm">Set by the contract.</p>
      <LockedRows
        rows={[
          ...(planet ? ([['Planet', planet]] as const) : []),
          ...(profile && !choosable
            ? ([['Climate', climateWords(profile)]] as const)
            : []),
        ]}
      />
      {choosable && (
        <div data-testid="mission-climate">
          <ReasonSelect
            label="Climate"
            value={profile.climate}
            shown={climateWords(profile)}
            disabled={disabled}
            options={climates.map(({ value, reason }) => ({
              value,
              label: titleWords(value),
              reason,
            }))}
            onChange={(value) => onClimate(value as SiteClimate)}
          />
          <p className="text-text-theme-secondary mt-1 text-xs">
            You can change this.
          </p>
        </div>
      )}
      {profile && mapNumber !== undefined && (
        <LockedRows
          rows={[
            ['Landform', titleWords(LANDFORM_WORDS[profile.landform])],
            ['Water', titleWords(WATER_WORDS[profile.water])],
            ['Settlement', titleWords(SETTLEMENT_WORDS[profile.settlement])],
            ['Map Number', String(mapNumber)],
          ]}
        />
      )}
    </div>
  );
}
