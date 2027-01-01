/**
 * The ground of a contract battle that names its site: the map it will be
 * fought on, what the contract fixed, and what a host may put in its place.
 */
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IMapConfiguration } from '@/types/encounter';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { Button, LoadingState, Notice } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { battleSetup } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { titleWords } from '@/utils/formatting/titleWords';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { siteTitle } from '@/utils/gameplay/battlefield/siteWords';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { MissionGround } from './missionLaunchPage.helpers';
import type { ILaunchGround } from './useLaunchGround';
import type { IMissionMap } from './useMissionMap';

import {
  CrowdedNotice,
  fogOf,
  GroundChoices,
  groundWords,
} from './MissionGroundControl';
import { climateWords, MissionSiteRows } from './MissionSiteRows';

/** Where the link beside the goal of the mission leads. */
export const GROUND_ID = 'mission-ground';

/** Stands behind the goal: on a phone the map is far below it. */
export const GroundLink = (): React.ReactElement => (
  <span className="lg:hidden">
    {' · '}
    <a
      href={`#${GROUND_ID}`}
      className="text-accent underline underline-offset-2"
    >
      Ground
    </a>
  </span>
);

/** The ground a host chose, as the other players read it. */
export const chosenGroundWords = (
  ground: MissionGround,
  battle: IContractBattle | undefined,
): string | undefined => {
  if (!('climate' in ground)) return groundWords(ground);
  const profile = battle?.site?.profile;
  return profile && `${siteTitle(profile)}, ${Math.round(profile.celsius)} °C`;
};

interface IMissionSitePanelProps {
  readonly viewer: 'solo' | 'host' | 'guest';
  /** The battle on the ground chosen; it has a site. */
  readonly battle: IContractBattle;
  readonly planet: string | undefined;
  /** `missionMap` with the ground chosen: what is drawn without a site's map. */
  readonly map: IMapConfiguration;
  readonly drawn: IMissionMap;
  readonly choice: ILaunchGround;
  /** For a guest: the words of another ground the host chose. */
  readonly hostGround?: string;
  /** For a guest: the battle is launched and has its own map. */
  readonly battleOpen?: boolean;
  readonly hidden?: string;
  /** `unitsOnMap`, for a board that is small. */
  readonly units: number;
  readonly disabled: boolean;
  readonly onChange: (ground: MissionGround | null) => void;
}

/** What stands beside the map, or alone while there is none. */
function SiteNews({
  drawn,
  choice: { refused, weather, retry },
}: Pick<IMissionSitePanelProps, 'drawn' | 'choice'>): React.ReactElement {
  const answer = drawn.made?.answer;
  const lines = [drawn.change, weather].filter(Boolean);
  const tryAgain = (again: () => void) => (
    <Button type="button" variant="secondary" onClick={again}>
      Try Again
    </Button>
  );
  return (
    <>
      {drawn.drawing && <LoadingState inline message="Drawing the map" />}
      {answer && 'failed' in answer && (
        <Notice
          tone={drawn.broke ? 'error' : 'warning'}
          action={drawn.broke && tryAgain(drawn.retry)}
        >
          {answer.failed}
        </Notice>
      )}
      <Notice tone="warning" action={retry && tryAgain(retry)}>
        {refused && `The climate stays as offered. ${refused}`}
      </Notice>
      <div aria-live="polite" className="text-sm empty:hidden">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </>
  );
}

export function MissionSitePanel({
  viewer,
  battle,
  planet,
  map,
  drawn,
  choice,
  hostGround,
  battleOpen = false,
  hidden,
  units,
  disabled,
  onChange,
}: IMissionSitePanelProps): React.ReactElement {
  const { ground, climates } = choice;
  const guest = viewer === 'guest';
  const host = viewer === 'host';
  const profile = battle.site?.profile;
  /** Another ground than the site's; a guest has no map of it. */
  const other = guest
    ? hostGround
    : ground && !('climate' in ground)
      ? groundWords(ground)
      : undefined;
  const unseen = guest && (battleOpen || !!other);
  const answer = other || unseen ? undefined : drawn.made?.answer;
  const failed = !!answer && 'failed' in answer;
  const shown = other || failed ? undefined : drawn.shown;
  // Where no map of the site is possible, the battle is on its preset.
  const own = profile && !failed ? siteTitle(profile) : titleWords(map.terrain);
  const offered = guest ? `${own}, Unless the Host Changes It` : own;
  const onSite = !other && !unseen;

  const beside = (
    <div className="flex flex-col gap-3">
      {onSite && <SiteNews drawn={drawn} choice={choice} />}
      <MissionSiteRows
        planet={planet}
        profile={onSite ? profile : undefined}
        mapNumber={
          onSite && !failed
            ? (shown?.origin.recipe.seed ?? battle.site?.seed)
            : undefined
        }
        climates={climates}
        disabled={disabled}
        onClimate={(climate) =>
          // The climate of the offer is no choice: its site stays as drawn.
          onChange(climate === choice.offeredClimate ? null : { climate })
        }
      />
      {host && (
        <Disclosure
          title={`Other Ground${other ? ` · ${other}` : ''}`}
          frame="line"
        >
          <div className="space-y-3">
            <GroundChoices {...{ ground, own, disabled, onChange }} />
          </div>
        </Disclosure>
      )}
      {host && <CrowdedNotice ground={ground} units={units} />}
    </div>
  );
  const pictured = !unseen && (shown || other || failed);
  return (
    <CampaignPanel
      title="Ground"
      headingId={GROUND_ID}
      data-testid={host ? 'coop-mission-ground' : 'mission-site'}
      note={battleOpen ? undefined : (other ?? offered)}
    >
      {unseen && (
        <p className="text-text-theme-secondary mb-3 text-sm">
          The map comes with the battle.
        </p>
      )}
      {pictured ? (
        <DeploymentZonePreview
          size={hexagonOf(shown?.board.radius ?? map.radius)}
          preset={map.terrain}
          mapNumber={map.mapNumber}
          board={shown?.board ?? map.board}
          mission={
            battleSetup(battle).victoryConditions.find(({ mission }) => mission)
              ?.mission
          }
          hiddenInformation={fogOf(hidden)}
          serverStarts={viewer === 'solo' ? undefined : 'sides'}
          onNewMap={
            host && !shown
              ? (mapNumber) => onChange({ terrain: map.terrain, mapNumber })
              : undefined
          }
          disabled={disabled}
          stale={!!shown && drawn.drawing}
          // The site of the map drawn, not of the climate still being drawn.
          ground={shown && previewGround(shown.origin.recipe.site)}
          beside={beside}
          foldKey
        />
      ) : (
        beside
      )}
    </CampaignPanel>
  );
}
