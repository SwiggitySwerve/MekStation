/** What the host of a co-op campaign may put in place of the offer's ground. */
import { useId } from 'react';

import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { Button, ReasonSelect } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { titleWords } from '@/utils/formatting/titleWords';

import type { MissionGround } from './missionLaunchPage.helpers';
import type { ILaunchGround } from './useLaunchGround';

import { CrowdedNotice, GroundChoices } from './MissionGroundControl';
import { climateWords } from './MissionSiteRows';

/** Whether the planet can have another climate than the one offered. */
export const hasOtherClimate = ({
  climates,
  offeredClimate,
}: ILaunchGround): boolean =>
  climates.some(({ value, reason }) => value !== offeredClimate && !reason);

export function MissionGroundChoice({
  choice,
  profile,
  own,
  other,
  barred,
  units,
  disabled,
  onChange,
}: {
  readonly choice: ILaunchGround;
  /** Of the battle in the climate chosen; absent on other ground. */
  readonly profile?: ISiteProfile;
  /** The ground the mission has when the host chooses nothing. */
  readonly own: string;
  /** Another terrain or board, in words. */
  readonly other?: string;
  /** The company's units that the battle's air would kill, each named once. */
  readonly barred: readonly string[];
  readonly units: number;
  readonly disabled: boolean;
  /** `null` returns to the offer. */
  readonly onChange: (ground: MissionGround | null) => void;
}): React.ReactElement {
  const headingId = useId();
  const { ground, climates, offeredClimate, weather } = choice;
  const changed = !!ground && 'climate' in ground;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3
        id={headingId}
        className="text-text-theme-primary text-sm font-semibold"
      >
        Your Choice
      </h3>
      {profile && hasOtherClimate(choice) && (
        <div className="flex flex-col gap-2" data-testid="mission-climate">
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
            onChange={(value) => {
              const picked = climates.find((each) => each.value === value);
              // The climate of the offer is no choice: its site stays as drawn.
              if (picked)
                onChange(
                  picked.value === offeredClimate
                    ? null
                    : { climate: picked.value },
                );
            }}
          />
          <div aria-live="polite" className="text-sm">
            {changed && barred.length > 0 && (
              <p>{barred.join(', ')} cannot fight in this climate.</p>
            )}
            {weather && <p>{weather}</p>}
          </div>
          {changed && offeredClimate && (
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              disabled={disabled}
              onClick={() => onChange(null)}
            >
              Back to {titleWords(offeredClimate)}
            </Button>
          )}
        </div>
      )}
      <Disclosure
        title={`Other Ground${other ? ` · ${other}` : ''}`}
        frame="line"
      >
        <div className="space-y-3">
          <GroundChoices {...{ ground, own, disabled, onChange }} />
        </div>
      </Disclosure>
      {other && (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          disabled={disabled}
          onClick={() => onChange(null)}
        >
          Use Contract Ground
        </Button>
      )}
      <CrowdedNotice ground={ground} units={units} />
    </section>
  );
}
