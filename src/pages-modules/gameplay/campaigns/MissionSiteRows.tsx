/** What is fixed about the ground of a contract battle. */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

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

/** Each value is text, with a padlock where it cannot change any more. */
export function MissionSiteRows({
  planet,
  profile,
  mapNumber,
  climate,
}: {
  readonly planet: string | undefined;
  /** Absent where the battle is not on the ground of its site. */
  readonly profile?: ISiteProfile;
  /** Absent where there is no map of the site. */
  readonly mapNumber?: number;
  /** `open` for a guest, whose host can change it; `choice` has its own field. */
  readonly climate: 'locked' | 'open' | 'choice';
}): React.ReactElement {
  const rows: readonly (readonly [string, string | undefined])[] = [
    ['Planet', planet],
    [
      'Climate',
      profile && climate !== 'choice' ? climateWords(profile) : undefined,
    ],
    ...(profile && mapNumber !== undefined
      ? ([
          ['Landform', titleWords(LANDFORM_WORDS[profile.landform])],
          ['Water', titleWords(WATER_WORDS[profile.water])],
          ['Settlement', titleWords(SETTLEMENT_WORDS[profile.settlement])],
          ['Map Number', String(mapNumber)],
        ] as const)
      : []),
  ];
  return (
    <div className="flex flex-col gap-2">
      <p className="text-text-theme-secondary text-sm">Set by the contract.</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {rows.map(
          ([label, value]) =>
            value !== undefined && (
              <div key={label} className="min-w-0">
                <dt className="text-text-theme-secondary">{label}</dt>
                <dd className="text-text-theme-primary flex items-center gap-2 [overflow-wrap:anywhere]">
                  {(label !== 'Climate' || climate === 'locked') && (
                    <AppIcon
                      name="lock"
                      size="inline"
                      label="Locked"
                      className="text-text-theme-secondary shrink-0"
                    />
                  )}
                  {value}
                </dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
