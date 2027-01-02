/**
 * The ground of a contract battle that names its site: the map it will be
 * fought on, what the contract fixed, and what a host may put in its place.
 */
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IMapConfiguration } from '@/types/encounter';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { PICTURE_BOX } from '@/components/gameplay/BattlefieldPicture';
import { frameOf } from '@/components/gameplay/battlefieldPicture.geometry';
import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { Button, LoadingState, Notice } from '@/components/ui';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { battleSetup } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { missionBoardRadius } from '@/lib/campaign/encounter/missionBoard';
import { titleWords } from '@/utils/formatting/titleWords';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { siteTitle } from '@/utils/gameplay/battlefield/siteWords';
import { sizeOf, sizeOfMap } from '@/utils/gameplay/boardShape';
import { boardWords } from '@/utils/gameplay/terrainSummary';

import type { MissionGround } from './missionLaunchPage.helpers';
import type { ILaunchGround } from './useLaunchGround';
import type { IMissionMap } from './useMissionMap';
import type { IStoredMap } from './useStoredMissionMap';

import { hasOtherClimate, MissionGroundChoice } from './MissionGroundChoice';
import { fogOf, groundWords } from './MissionGroundControl';
import { MissionSiteRows } from './MissionSiteRows';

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
      See the Map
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
  /** Solo: the map of a battle opened before, which the launch opens again. */
  readonly kept?: IStoredMap;
  readonly choice: ILaunchGround;
  /** For a guest: the words of another ground the host chose. */
  readonly hostGround?: string;
  /** For a guest: the battle is launched and has its own map. */
  readonly battleOpen?: boolean;
  readonly hidden?: string;
  /** The company's units that the battle's air would kill, each named once. */
  readonly barred?: readonly string[];
  /** `unitsOnMap`, for a board that is small. */
  readonly units: number;
  readonly disabled: boolean;
  readonly onChange: (ground: MissionGround | null) => void;
}

/** The corners of a map, which are all that its frame depends on. */
const cornersOf = (radius: number) =>
  [
    [radius, 0],
    [0, radius],
    [-radius, radius],
    [-radius, 0],
    [0, -radius],
    [radius, -radius],
  ].map(([q, r]) => ({ q: q!, r: r! }));

/** As high as the map that is being drawn, so that the page does not jump. */
function MapPlace({
  radius,
  beside,
}: {
  readonly radius: number;
  readonly beside: React.ReactNode;
}): React.ReactElement {
  const { width, height } = frameOf(cornersOf(radius), 0);
  return (
    <div className="@container" data-testid="map-place">
      {/* The same columns and rows as DeploymentZonePreview. */}
      <div className="grid grid-cols-1 gap-1 @md:gap-4 @2xl:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <div className={`mb-2 ${CONTROL_HEIGHT}`} />
          <div
            className={`${PICTURE_BOX} flex items-center justify-center`}
            style={{ aspectRatio: `${width} / ${height}` }}
          >
            <LoadingState inline message="Drawing the map" />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3 @2xl:w-96">
          <div className={`mb-2 ${CONTROL_HEIGHT} @2xl:hidden`} />
          {beside}
        </div>
      </div>
    </div>
  );
}

/** What stands beside the map, or alone while there is none. */
function SiteNews({
  drawn,
  kept,
  choice: { refused, retry },
}: Pick<
  IMissionSitePanelProps,
  'drawn' | 'kept' | 'choice'
>): React.ReactElement {
  const answer = drawn.made?.answer;
  const tryAgain = (again: () => void) => (
    <Button type="button" variant="secondary" onClick={again}>
      Try Again
    </Button>
  );
  return (
    <>
      {drawn.drawing && drawn.shown && (
        <LoadingState inline message="Drawing the map" />
      )}
      {answer && 'failed' in answer && (
        <Notice
          tone={drawn.broke ? 'error' : 'warning'}
          action={drawn.broke && tryAgain(drawn.retry)}
        >
          {answer.failed}
        </Notice>
      )}
      <Notice action={kept && tryAgain(kept.retry)}>
        {kept?.failed &&
          'You opened this battle before, and its map could not be read.'}
      </Notice>
      <Notice tone="warning" action={retry && tryAgain(retry)}>
        {refused && `The climate stays as offered. ${refused}`}
      </Notice>
    </>
  );
}

export function MissionSitePanel({
  viewer,
  battle,
  planet,
  map: usual,
  drawn,
  kept,
  choice,
  hostGround,
  battleOpen = false,
  hidden,
  barred = [],
  units,
  disabled,
  onChange,
}: IMissionSitePanelProps): React.ReactElement {
  const { ground } = choice;
  const guest = viewer === 'guest';
  const host = viewer === 'host';
  const profile = battle.site?.profile;
  const stored = kept?.stored;
  const map = stored?.mapConfig ?? usual;
  const keptOwn = stored?.origin &&
    stored.mapConfig.board && {
      board: stored.mapConfig.board,
      origin: stored.origin,
    };
  /** Another ground than the site's; a guest has no map of it. */
  const other = guest
    ? hostGround
    : ground && !('climate' in ground)
      ? groundWords(ground)
      : stored && !keptOwn
        ? map.board
          ? boardWords(map.board)
          : titleWords(map.terrain)
        : undefined;
  const unseen = guest && (battleOpen || !!other);
  const answer = other || unseen ? undefined : drawn.made?.answer;
  const failed = !!answer && 'failed' in answer;
  const shown = other || failed ? undefined : (keptOwn ?? drawn.shown);
  // Where no map of the site is possible, the battle is on its preset.
  const own = profile && !failed ? siteTitle(profile) : titleWords(map.terrain);
  const offered = guest
    ? `${own}, Unless the Host Changes It${hidden ? '' : ' or Hides Forces'}`
    : own;
  const onSite = !other && !unseen;

  const beside = (
    <div className="flex flex-col gap-3">
      {onSite && <SiteNews drawn={drawn} kept={kept} choice={choice} />}
      <MissionSiteRows
        planet={planet}
        profile={onSite ? profile : undefined}
        mapNumber={
          onSite && !failed
            ? (shown?.origin.recipe.seed ?? battle.site?.seed)
            : undefined
        }
        climate={
          guest ? 'open' : host && hasOtherClimate(choice) ? 'choice' : 'locked'
        }
      />
      {host && (
        <MissionGroundChoice
          profile={onSite ? profile : undefined}
          {...{ choice, own, other, barred, units, disabled, onChange }}
        />
      )}
    </div>
  );
  return (
    <CampaignPanel
      title="Ground"
      headingId={GROUND_ID}
      data-testid={host ? 'coop-mission-ground' : 'mission-site'}
      note={battleOpen ? undefined : (other ?? offered)}
    >
      {unseen && (
        <p className="text-text-theme-secondary mb-3 text-sm">
          {battleOpen
            ? 'The map comes with the battle.'
            : 'The host chose another ground: its map comes with the battle, and the conditions can differ from the briefing.'}
        </p>
      )}
      {/* Always here, so that a screen reader hears each new line. */}
      <div aria-live="polite" className="text-sm [&>p]:mb-3">
        {onSite && drawn.change && <p>{drawn.change}</p>}
        {shown && !keptOwn && drawn.shown?.dropped && (
          <p>{drawn.shown.dropped}</p>
        )}
        {stored && <p>You opened this battle before, so its map is kept.</p>}
      </div>
      {!unseen && (shown || other || failed) ? (
        <DeploymentZonePreview
          size={shown ? sizeOf(shown.board) : sizeOfMap(map)}
          preset={map.terrain}
          mapNumber={map.mapNumber}
          board={shown?.board ?? map.board}
          mission={
            battleSetup(battle).victoryConditions.find(({ mission }) => mission)
              ?.mission
          }
          hiddenInformation={stored ? map.hiddenInformation : fogOf(hidden)}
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
          foldKey="first"
          enemy
        />
      ) : !unseen && (drawn.drawing || kept?.reading) ? (
        <MapPlace
          radius={missionBoardRadius(battle, units) ?? map.radius}
          beside={beside}
        />
      ) : (
        beside
      )}
    </CampaignPanel>
  );
}
