import React, { useMemo, useState } from 'react';
import { useStore } from 'zustand';

import type { IStarmapLegendEntry } from '@/components/campaign/StarmapDisplay.model';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { PlanetTravelWarning } from '@/components/campaign/PlanetTravelWarning';
import { StarmapDisplay } from '@/components/campaign/StarmapDisplay';
import { StarMapFailedNotice } from '@/components/campaign/StarMapFailedNotice';
import {
  formatTravelReason,
  formatArrivalDate,
  StarmapLensDetails,
  StarmapPreviewDetails,
} from '@/components/campaign/StarmapTravelDetails';
import { StarSystemSearch } from '@/components/campaign/StarSystemSearch';
import { useDayWarningGate } from '@/components/campaign/useDayWarningGate';
import { useStarMap } from '@/components/campaign/useStarMap';
import { Button, Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { type IStarMap } from '@/lib/starmap/starMap';
import {
  buildStarmapSystemLens,
  type IStarmapSystemLens,
} from '@/lib/starmap/starmapTravelLenses';
import { DEFAULT_STARMAP_TRAVEL_RULES } from '@/lib/starmap/starmapTravelRules';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  renderPendingCampaignPage,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { arrivalNewsOf } from '@/stores/campaign/campaignJourney';
import { plural } from '@/utils/formatting/plural';

type SystemAnnotationTone = 'safe' | 'warn' | 'risk';

const LOADING = {
  title: 'Starmap',
  subtitle: 'Loading the star map...',
} as const;

/** The owners on the map, the largest realm first; disputes have no entry. */
function legendOf(
  systems: readonly IStarSystem[],
): readonly IStarmapLegendEntry[] {
  const realms = new Map<string, { color: string; count: number }>();
  for (const { faction, factionCodes, color } of systems) {
    if (factionCodes.length > 1) continue;
    const realm = realms.get(faction);
    if (realm) realm.count += 1;
    else realms.set(faction, { color, count: 1 });
  }
  return [...realms]
    .sort(([, a], [, b]) => b.count - a.count)
    .map(([name, { color }]) => ({ name, color }));
}

export default function CampaignStarmapPage(): React.ReactElement {
  const shell = useCampaignPageShell('Starmap');
  const { map, retry } = useStarMap();
  const pending = renderPendingCampaignPage(
    map === 'loading' ? { ...shell, isLoadingCampaign: true } : shell,
    LOADING,
  );
  if (pending) return pending;
  return (
    <CampaignPageFrameFromShell
      shell={shell}
      frame={{
        title: 'Starmap',
        subtitle: 'Choose a system and see what the journey costs.',
        currentPage: 'starmap',
        coopRouteId: 'starmap',
      }}
    >
      {typeof map === 'string' ? (
        <StarMapFailedNotice onRetry={retry} />
      ) : (
        <CampaignStarmap shell={shell} map={map} />
      )}
    </CampaignPageFrameFromShell>
  );
}

function CampaignStarmap({
  shell,
  map,
}: {
  readonly shell: ReturnType<typeof useCampaignPageShell>;
  readonly map: IStarMap;
}): React.ReactElement {
  const { store } = shell;
  const campaign = getLoadedCampaign(shell);
  const dayWarnings = useDayWarningGate();
  const currentSystemId = campaign.currentSystemId ?? 'terra';
  const [selectedSystemId, setSelectedSystemId] =
    useState<string>(currentSystemId);

  const currentSystem = map.findSystem(currentSystemId, campaign.currentDate);
  const selectedSystem = map.findSystem(selectedSystemId, campaign.currentDate);
  const systems = map.systemsOn(campaign.currentDate);
  const mapSystems = useMemo(() => {
    const isShown = systems.some(({ id }) => id === currentSystemId);
    const here = map.findSystem(currentSystemId, campaign.currentDate);
    return isShown || !here ? systems : [...systems, here];
  }, [campaign.currentDate, currentSystemId, map, systems]);
  const legend = useMemo(() => legendOf(systems), [systems]);

  const selectedIsCurrentSystem = selectedSystemId === currentSystemId;
  const activityLog = useStore(store, (state) => state.activityLog);
  const arrivalNews = selectedIsCurrentSystem
    ? arrivalNewsOf(activityLog, campaign)
    : undefined;
  const travelPreview = useMemo(
    // The store plans the journey of the campaign it holds, which is this one.
    // There is no journey to the system the company is in.
    () =>
      campaign && !selectedIsCurrentSystem
        ? store.getState().previewTravelToSystem(selectedSystemId)
        : null,
    [campaign, selectedIsCurrentSystem, selectedSystemId, store],
  );
  const route = useMemo(
    () => travelPreview?.route.map(({ position }) => position),
    [travelPreview],
  );

  const selectedLens = useMemo(() => {
    const lens = buildStarmapSystemLens(campaign, selectedSystemId);
    // The lens counts the open way; the journey may have to go around.
    return lens && travelPreview?.route.length
      ? { ...lens, jumpsRequired: travelPreview.jumpCount }
      : lens;
  }, [campaign, selectedSystemId, travelPreview]);
  const systemAnnotations = useMemo(
    () =>
      Object.fromEntries(
        [
          selectedLens,
          buildStarmapSystemLens(campaign, currentSystemId),
        ].flatMap((lens) =>
          lens
            ? [
                [
                  lens.systemId,
                  {
                    label: formatSystemAnnotationLabel(lens),
                    tone: annotationToneForLens(lens),
                  },
                ],
              ]
            : [],
        ),
      ),
    [campaign, currentSystemId, selectedLens],
  );

  const handleTravel = (): void => {
    if (!selectedSystemId || !travelPreview) return;
    dayWarnings.guard(
      travelPreview.elapsedDays,
      (withoutPilots) =>
        store.getState().travelToSystem(selectedSystemId, withoutPilots),
      travelPreview.travelFees,
    );
  };

  const canApproveTravel = travelPreview?.status === 'ready';
  // Every reason a journey cannot start, said once, under the button.
  const travelActionReason = selectedIsCurrentSystem
    ? `${currentSystem?.name ?? currentSystemId} is already the campaign location. Choose another system to plan a journey.`
    : travelPreview?.status === 'blocked'
      ? travelPreview.reasons.map(formatTravelReason).join(' ')
      : travelPreview
        ? null
        : formatTravelReason(undefined);
  const timing = (
    <span data-testid="starmap-arrival-date">
      {selectedIsCurrentSystem
        ? `${formatCampaignDate(campaign.currentDate)} (now)`
        : formatArrivalDate(travelPreview)}
    </span>
  );
  const status = (
    <span className="capitalize" data-testid="starmap-route-status">
      {selectedIsCurrentSystem
        ? 'at destination'
        : (travelPreview?.status ?? 'blocked')}
    </span>
  );
  // Before another system is chosen there is no journey to price.
  const journey = selectedIsCurrentSystem
    ? [
        { label: 'Status', value: status },
        { label: 'Current Date', value: timing },
      ]
    : [
        { label: 'Status', value: status },
        {
          label: 'Jumps',
          value: (
            <span data-testid="starmap-jump-count">
              {travelPreview?.jumpCount ?? 0}
            </span>
          ),
        },
        {
          label: 'Elapsed',
          value: (
            <span data-testid="starmap-elapsed-days">
              {plural(travelPreview?.elapsedDays ?? 0, 'day')}
            </span>
          ),
        },
        { label: 'Arrival', value: timing },
        ...(travelPreview
          ? [
              {
                label: 'Travel Fees',
                value: (
                  <span data-testid="starmap-travel-fees">
                    {campaign.options.payForTransport === false
                      ? 'Free'
                      : travelPreview.travelFees.format()}
                  </span>
                ),
              },
              {
                label: 'Upkeep',
                value: (
                  <span data-testid="starmap-daily-costs">
                    {travelPreview.dailyCosts.format()}
                  </span>
                ),
              },
              {
                label: 'Projected Funds',
                value: (
                  <span data-testid="starmap-projected-funds">
                    {travelPreview.projectedFunds.format()}
                  </span>
                ),
              },
            ]
          : []),
      ];

  return (
    <>
      <div
        className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.9fr)]"
        data-testid="starmap-travel-controls"
      >
        <CampaignPanel
          title="Journey"
          note={
            selectedIsCurrentSystem && selectedLens ? undefined : (
              <>
                From{' '}
                <span
                  className="text-text-theme-primary font-semibold"
                  data-testid="starmap-current-system"
                >
                  {currentSystem?.name ?? currentSystemId}
                </span>
              </>
            )
          }
        >
          <div className="space-y-3">
            <StarSystemSearch
              label="Destination"
              systems={mapSystems}
              selected={selectedSystem}
              onSelect={setSelectedSystemId}
            />
            <div className="space-y-3" data-testid="starmap-travel-preview">
              <CampaignFactList facts={journey} className="sm:grid-cols-2" />
              {travelPreview ? (
                <StarmapPreviewDetails preview={travelPreview} />
              ) : null}
            </div>
          </div>
        </CampaignPanel>

        <CampaignPanel
          title={
            selectedIsCurrentSystem ? 'Current System' : 'Destination System'
          }
          data-testid="starmap-lens-panel"
        >
          {arrivalNews && (
            <Notice
              tone="info"
              className="mb-3"
              data-testid="starmap-arrival-news"
            >
              {arrivalNews}
            </Notice>
          )}
          <StarmapLensDetails
            lens={selectedLens}
            isCurrentSystem={selectedIsCurrentSystem}
          />
          <div className="mt-4">
            <PlanetTravelWarning
              campaign={campaign}
              systemId={selectedSystemId}
            />
            <HostOnly to="move the company">
              <Button
                variant="primary"
                fullWidth
                onClick={handleTravel}
                disabled={!canApproveTravel}
                aria-describedby={
                  travelActionReason ? 'starmap-travel-why' : undefined
                }
                data-testid="starmap-travel-btn"
              >
                Approve Travel
              </Button>
            </HostOnly>
          </div>
          {travelActionReason ? (
            <p
              id="starmap-travel-why"
              className="text-text-theme-secondary mt-2 text-sm"
              data-testid="starmap-travel-action-reason"
            >
              {travelActionReason}
            </p>
          ) : null}
        </CampaignPanel>
      </div>

      <div
        className="border-edge-box rounded-control h-[60vh] w-full overflow-hidden border sm:h-[600px]"
        data-testid="starmap-container"
      >
        <StarmapDisplay
          systems={mapSystems}
          legend={legend}
          currentSystem={currentSystemId}
          route={route}
          jumpRangeLy={DEFAULT_STARMAP_TRAVEL_RULES.maxJumpDistanceLy}
          selectedSystem={selectedSystemId}
          systemAnnotations={systemAnnotations}
          onSystemClick={setSelectedSystemId}
        />
      </div>

      <div className="text-text-theme-secondary mt-4 text-xs">
        {systems.length} systems in {campaign.currentDate.getUTCFullYear()}. The
        dashed circle is one jump,{' '}
        {DEFAULT_STARMAP_TRAVEL_RULES.maxJumpDistanceLy} light-years. Blue lines
        lead to every system one jump from the selected one. Stripes mark a
        disputed system. Map data: adapted from{' '}
        <a
          className="underline"
          href="https://github.com/MegaMek/mm-data"
          target="_blank"
          rel="noreferrer"
        >
          MegaMek Data
        </a>{' '}
        by The MegaMek Team,{' '}
        <a
          className="underline"
          href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
          target="_blank"
          rel="license noreferrer"
        >
          CC BY-NC-SA 4.0
        </a>
        .
      </div>
      <div
        className="text-text-theme-secondary mt-2 text-xs"
        data-testid="starmap-annotation-legend"
      >
        Map tags show jump distance, active contracts, deadlines, and risk in
        words.
      </div>
      {dayWarnings.dialog}
    </>
  );
}

function annotationToneForLens(lens: IStarmapSystemLens): SystemAnnotationTone {
  if (lens.riskLevel === 'high' || !lens.withinTravelOrderRange) return 'risk';
  if (lens.contractCount > 0 || lens.riskLevel === 'medium') return 'warn';
  return 'safe';
}

function formatSystemAnnotationLabel(lens: IStarmapSystemLens): string {
  const routeLabel =
    lens.jumpsRequired === undefined
      ? 'no way there'
      : lens.jumpsRequired === 1
        ? '1 jump'
        : `${lens.jumpsRequired} jumps`;
  if (lens.contractCount > 0) {
    return `${routeLabel} / ${lens.contractCount} contract${
      lens.contractCount === 1 ? '' : 's'
    }`;
  }
  if (lens.riskLevel !== 'low') {
    return `${routeLabel} / ${lens.riskLevel} risk`;
  }
  return routeLabel;
}
