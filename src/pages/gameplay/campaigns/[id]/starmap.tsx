import React, { useMemo, useState } from 'react';

import type { IStarmapLegendEntry } from '@/components/campaign/StarmapDisplay.model';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { StarmapDisplay } from '@/components/campaign/StarmapDisplay';
import {
  formatTravelReason,
  formatTravelTimingMetric,
  Metric,
  StarmapLensDetails,
  StarmapPreviewDetails,
} from '@/components/campaign/StarmapTravelDetails';
import { StarSystemSearch } from '@/components/campaign/StarSystemSearch';
import { useDayWarningGate } from '@/components/campaign/useDayWarningGate';
import { useStarMap } from '@/components/campaign/useStarMap';
import { Button } from '@/components/ui';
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
  const subtitle = getLoadedCampaign(shell).name;
  return (
    <CampaignPageFrameFromShell
      shell={shell}
      frame={{
        title: 'Starmap',
        subtitle,
        currentPage: 'starmap',
        coopRouteId: 'starmap',
      }}
    >
      {typeof map === 'string' ? (
        <div className="space-y-3 text-sm" role="alert">
          <p className="text-text-theme-primary">
            The star map could not be loaded. Check the connection and try
            again.
          </p>
          <Button onClick={retry}>Retry</Button>
        </div>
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

  const travelPreview = useMemo(
    // The store plans the journey of the campaign it holds, which is this one.
    () => campaign && store.getState().previewTravelToSystem(selectedSystemId),
    [campaign, selectedSystemId, store],
  );
  const route = useMemo(
    () => travelPreview?.route.map(({ position }) => position),
    [travelPreview],
  );

  const selectedLens = useMemo(
    () => buildStarmapSystemLens(campaign, selectedSystemId),
    [campaign, selectedSystemId],
  );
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

  const selectedIsCurrentSystem = selectedSystemId === currentSystemId;
  const selectedIsBlockedCurrentSystem =
    selectedIsCurrentSystem &&
    travelPreview?.status === 'blocked' &&
    travelPreview.reasons.some((reason) =>
      reason.startsWith('destination-current-system:'),
    );

  const handleTravel = (): void => {
    if (!selectedSystemId || !travelPreview) return;
    dayWarnings.guard(
      travelPreview.elapsedDays,
      () => void store.getState().travelToSystem(selectedSystemId),
      travelPreview.travelFees,
    );
  };

  const canApproveTravel = travelPreview?.status === 'ready';
  const travelDisabled = !canApproveTravel;
  const travelButtonLabel = canApproveTravel
    ? 'Approve travel'
    : selectedIsCurrentSystem
      ? `Already at ${selectedSystem?.name ?? 'current system'}`
      : 'Travel unavailable';
  const travelActionReason =
    travelPreview?.status === 'blocked'
      ? formatTravelReason(travelPreview.reasons[0])
      : null;

  return (
    <>
      <div
        className="border-border-theme bg-surface-theme mb-4 grid gap-4 rounded border p-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.9fr)]"
        data-testid="starmap-travel-controls"
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="text-sm">
              <div className="text-text-theme-secondary text-xs font-semibold tracking-wider uppercase">
                Current location
              </div>
              <div
                className="text-text-theme-primary font-mono"
                data-testid="starmap-current-system"
              >
                {currentSystem?.name ?? currentSystemId}
              </div>
            </div>

            <div className="sm:col-span-2">
              <StarSystemSearch
                label="Destination"
                systems={mapSystems}
                selected={selectedSystem}
                onSelect={setSelectedSystemId}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Metric
              label="Status"
              // 'blocked' is the engine's word for "no travel to plan" — but
              // when the only block is that the fleet is already AT the
              // selected system, the player just completed a successful
              // arrival and the cell must say so (re-audit DC-05).
              value={
                selectedIsBlockedCurrentSystem
                  ? 'at destination'
                  : (travelPreview?.status ?? 'blocked')
              }
              testId="starmap-route-status"
            />
            <Metric
              label="Jumps"
              value={String(travelPreview?.jumpCount ?? 0)}
              testId="starmap-jump-count"
            />
            <Metric
              label="Elapsed"
              value={`${travelPreview?.elapsedDays ?? 0} days`}
              testId="starmap-elapsed-days"
            />
            <Metric
              label={
                selectedIsBlockedCurrentSystem ? 'Current date' : 'Arrival'
              }
              value={formatTravelTimingMetric(
                travelPreview,
                selectedIsBlockedCurrentSystem,
              )}
              testId="starmap-arrival-date"
            />
          </div>

          <StarmapPreviewDetails preview={travelPreview} />
        </div>

        <div className="border-border-theme-subtle border-l-0 pt-0 lg:border-l lg:pl-4">
          <StarmapLensDetails
            lens={selectedLens}
            isCurrentSystem={selectedIsCurrentSystem}
          />
          <button
            type="button"
            onClick={handleTravel}
            disabled={travelDisabled}
            className={
              canApproveTravel
                ? 'bg-accent text-text-on-accent mt-4 w-full rounded px-4 py-2 text-sm font-semibold transition-colors hover:opacity-90'
                : 'border-border-theme-subtle bg-surface-raised text-text-theme-secondary mt-4 w-full cursor-not-allowed rounded border px-4 py-2 text-sm font-semibold'
            }
            data-testid="starmap-travel-btn"
          >
            {travelButtonLabel}
          </button>
          {travelActionReason ? (
            <p
              className="text-text-theme-secondary mt-2 text-xs"
              data-testid="starmap-travel-action-reason"
            >
              {travelActionReason}
            </p>
          ) : null}
        </div>
      </div>

      <div
        className="border-border-theme h-[60vh] w-full overflow-hidden rounded border sm:h-[600px]"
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
