/** @spec openspec/specs/campaign-refit-and-prestige/spec.md */
import type { NextRouter } from 'next/router';
import type { ParsedUrlQuery } from 'querystring';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import type { TabInfo, TabManagerState } from '@/stores/useTabManagerStore';

import { navigateToCampaignCustomizerReturn } from '@/lib/campaign/customizer/campaignCustomizerNavigation';
import {
  buildCampaignCustomizerHref,
  buildCampaignCustomizerReturnHref,
  parseCampaignCustomizerRouteState,
  type CampaignCustomizerRouteState,
} from '@/lib/campaign/customizer/campaignCustomizerRoute';
import {
  buildCampaignEditorUnitState,
  campaignEditorSessionKey,
} from '@/lib/campaign/customizer/campaignCustomizerSession';
import {
  loadCampaignRefitDesign,
  resolveAssignedRefitBaseline,
  type CampaignRefitDesignLoad,
} from '@/lib/campaign/customizer/campaignRefitAssignedDesign';
import { resolveUnitConfiguration } from '@/lib/campaign/refit/unitConfiguration';
import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import {
  createUnitFromFullState,
  getUnitStore,
} from '@/stores/unitStoreRegistry';
import { logger } from '@/utils/logger';
import { generateUUID } from '@/utils/uuid';

import type { CampaignCustomizerSession } from './CampaignCustomizerSessionContext';

type EditorSource =
  | { readonly kind: 'pending' }
  | {
      readonly kind: 'ready';
      readonly currentConfiguration: CampaignCustomizerSession['currentConfiguration'];
      readonly assignedState:
        | Extract<CampaignRefitDesignLoad, { kind: 'assigned' }>['state']
        | null;
    }
  | { readonly kind: 'refused'; readonly message: string };

interface UseCampaignCustomizerRoutingArgs {
  readonly activeTabId: string | null;
  readonly addTab: TabManagerState['addTab'];
  readonly isHydrated: boolean;
  readonly nextRouter: NextRouter;
  readonly routerIsReady: boolean;
  readonly routerTabId: CustomizerTabId;
  readonly selectTab: TabManagerState['selectTab'];
  readonly setLastSubTab: TabManagerState['setLastSubTab'];
  readonly tabs: readonly TabInfo[];
}

interface CampaignCustomizerRoutingResult {
  readonly campaignRoute: CampaignCustomizerRouteState | null;
  readonly campaignSession: CampaignCustomizerSession | null;
  readonly isCampaignLoading: boolean;
  readonly isCampaignSyncPending: boolean;
  readonly returnToCampaign: () => void;
  readonly unavailableUnitId: string | null;
}

function browserQuery(asPath: string): ParsedUrlQuery | null {
  if (typeof window === 'undefined') return null;
  const query: ParsedUrlQuery = {};
  const search = new URL(asPath, window.location.href).search;
  // Before router hydration, asPath can omit the browser's query string.
  const params = new URLSearchParams(search || window.location.search);
  params.forEach((value, key) => {
    const existing = query[key];
    if (existing === undefined) {
      query[key] = value;
      return;
    }
    query[key] = Array.isArray(existing)
      ? [...existing, value]
      : [existing, value];
  });
  return query;
}

export function useCampaignCustomizerRouting({
  activeTabId,
  addTab,
  isHydrated,
  nextRouter,
  routerIsReady,
  routerTabId,
  selectTab,
  setLastSubTab,
  tabs,
}: UseCampaignCustomizerRoutingArgs): CampaignCustomizerRoutingResult {
  const ensuredCampaignSessionRef = useRef<string | null>(null);
  const campaignStore = useCampaignStore();
  const campaign = useStore(campaignStore, (state) => state.campaign);
  const rehydratedCampaignId = useStore(
    campaignStore,
    (state) => state.rehydratedCampaignId,
  );
  const loadCampaign = useCampaignPersistenceStore(
    (state) => state.loadCampaign,
  );
  const baseVersion = useCampaignPersistenceStore((state) => state.baseVersion);
  const dirty = useCampaignPersistenceStore((state) => state.dirty);
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  // The campaign id whose server load has settled, success or failure.
  const [loadSettledFor, setLoadSettledFor] = useState<string | null>(null);

  const campaignRoute = useMemo(() => {
    const parsedRoute = parseCampaignCustomizerRouteState(nextRouter.query);
    if (parsedRoute) return parsedRoute;
    const fallbackQuery = browserQuery(nextRouter.asPath);
    return fallbackQuery
      ? parseCampaignCustomizerRouteState(fallbackQuery)
      : null;
  }, [nextRouter.asPath, nextRouter.query]);
  // Same rule as the campaign page shell (`useCampaignRouteLoader`): a
  // storage-rehydrated copy this session has not validated against the
  // server (baseVersion 0) is refetched, or the refit save writes against
  // version 0 and is refused. The editor is built once from the campaign,
  // so nothing is built from that copy until its load settles; a failed
  // load falls back to the cached copy.
  const awaitingServerCopy = Boolean(
    campaignRoute &&
    campaign?.id === campaignRoute.campaignId &&
    !dirty &&
    baseVersion === 0 &&
    rehydratedCampaignId === campaignRoute.campaignId &&
    loadSettledFor !== campaignRoute.campaignId,
  );
  const campaignUnit = useMemo(
    () =>
      campaignRoute
        ? (rosterUnits.find((unit) => unit.unitId === campaignRoute.unitId) ??
          null)
        : null,
    [campaignRoute, rosterUnits],
  );
  // The editor opens a bound unit's verified assigned copy; the identity is
  // part of the key, so a roster change never reuses another unit's copy.
  const designKey =
    campaignRoute?.editorUnitId &&
    campaign?.id === campaignRoute.campaignId &&
    campaignUnit &&
    !awaitingServerCopy
      ? [
          campaignEditorSessionKey(
            campaignRoute.campaignId,
            campaignRoute.unitId,
            campaignRoute.editorUnitId,
          ),
          campaignUnit.unitRef ?? '',
          campaignUnit.unitSource ?? '',
          campaignUnit.sourceVersion ?? '',
        ].join('|')
      : null;
  const [designLoad, setDesignLoad] = useState<{
    readonly key: string;
    readonly load: CampaignRefitDesignLoad;
  } | null>(null);
  const requestedDesignKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!designKey || !campaignRoute?.editorUnitId || !campaignUnit) return;
    if (requestedDesignKeyRef.current === designKey) return;
    requestedDesignKeyRef.current = designKey;
    void loadCampaignRefitDesign({
      campaignId: campaignRoute.campaignId,
      unit: campaignUnit,
      editorUnitId: campaignRoute.editorUnitId,
      rulesLevel: campaignRoute.rulesLevel,
    })
      .catch(
        (error: unknown): CampaignRefitDesignLoad => ({
          kind: 'refused',
          message: `The assigned design could not be opened: ${String(error)}`,
        }),
      )
      .then((load) => {
        if (requestedDesignKeyRef.current !== designKey) return;
        setDesignLoad({ key: designKey, load });
      });
  }, [campaignRoute, campaignUnit, designKey]);

  const editorSource = useMemo((): EditorSource | null => {
    if (!designKey || !campaign || !campaignRoute) return null;
    const load = designLoad?.key === designKey ? designLoad.load : null;
    if (!load) return { kind: 'pending' };
    if (load.kind === 'refused') return load;
    if (load.kind === 'legacy') {
      return {
        kind: 'ready',
        currentConfiguration: resolveUnitConfiguration(
          campaign,
          campaignRoute.unitId,
        ),
        assignedState: null,
      };
    }
    const baseline = resolveAssignedRefitBaseline(
      load.state,
      campaign.unitConfigurations?.[campaignRoute.unitId],
    );
    return baseline.kind === 'ready'
      ? {
          kind: 'ready',
          currentConfiguration: baseline.currentConfiguration,
          assignedState: load.state,
        }
      : baseline;
  }, [campaign, campaignRoute, designKey, designLoad]);
  const refusalMessage =
    editorSource?.kind === 'refused' ? editorSource.message : null;

  useEffect(() => {
    if (refusalMessage) {
      logger.warn(`[campaign refit] ${refusalMessage}`);
    }
  }, [refusalMessage]);

  const campaignSession = useMemo(() => {
    if (!campaignRoute || !campaign || !campaignUnit) return null;
    if (editorSource?.kind !== 'ready') return null;
    return {
      route: campaignRoute,
      unit: campaignUnit,
      campaignName: campaign.name,
      currentConfiguration: editorSource.currentConfiguration,
      returnHref: buildCampaignCustomizerReturnHref(campaignRoute),
    };
  }, [campaign, campaignRoute, campaignUnit, editorSource]);

  useEffect(() => {
    if (!campaignRoute) return;
    installCampaignPersistenceWiring();
  }, [campaignRoute]);

  useEffect(() => {
    if (!campaignRoute) return;
    if (campaign?.id === campaignRoute.campaignId && !awaitingServerCopy) {
      return;
    }
    const { campaignId } = campaignRoute;
    void loadCampaign(campaignId).finally(() => setLoadSettledFor(campaignId));
  }, [awaitingServerCopy, campaign?.id, campaignRoute, loadCampaign]);

  useEffect(() => {
    if (
      !campaignRoute ||
      !campaign ||
      !campaignUnit ||
      !isHydrated ||
      !routerIsReady ||
      awaitingServerCopy
    ) {
      return;
    }
    if (campaign.id !== campaignRoute.campaignId) return;

    if (!campaignRoute.editorUnitId) {
      const editorUnitId = generateUUID();
      void nextRouter.replace(
        buildCampaignCustomizerHref({
          ...campaignRoute,
          editorUnitId,
          tabId: routerTabId,
        }),
        undefined,
        { shallow: true },
      );
      return;
    }

    const sessionKey = campaignEditorSessionKey(
      campaignRoute.campaignId,
      campaignRoute.unitId,
      campaignRoute.editorUnitId,
    );
    if (editorSource?.kind !== 'ready') return;
    if (ensuredCampaignSessionRef.current !== sessionKey) {
      const { assignedState, currentConfiguration } = editorSource;
      if (!getUnitStore(campaignRoute.editorUnitId)) {
        createUnitFromFullState(
          assignedState ??
            buildCampaignEditorUnitState({
              editorUnitId: campaignRoute.editorUnitId,
              unit: campaignUnit,
              currentConfiguration,
              rulesLevel: campaignRoute.rulesLevel,
            }),
        );
      }

      if (!tabs.some((tab) => tab.id === campaignRoute.editorUnitId)) {
        addTab({
          id: campaignRoute.editorUnitId,
          name: campaignUnit.unitName,
          tonnage: currentConfiguration.tonnage,
        });
      }
      setLastSubTab(campaignRoute.editorUnitId, routerTabId);
      ensuredCampaignSessionRef.current = sessionKey;
    }

    if (activeTabId !== campaignRoute.editorUnitId) {
      selectTab(campaignRoute.editorUnitId);
    }
  }, [
    activeTabId,
    addTab,
    awaitingServerCopy,
    campaign,
    campaignRoute,
    campaignUnit,
    editorSource,
    isHydrated,
    nextRouter,
    routerIsReady,
    routerTabId,
    selectTab,
    setLastSubTab,
    tabs,
  ]);

  const isCampaignSyncPending = Boolean(
    campaignRoute &&
    (!campaignRoute.editorUnitId ||
      !tabs.some((tab) => tab.id === campaignRoute.editorUnitId)),
  );
  const isCampaignLoading = Boolean(
    campaignRoute &&
    (!campaign ||
      campaign.id !== campaignRoute.campaignId ||
      awaitingServerCopy ||
      !campaignRoute.editorUnitId ||
      editorSource?.kind === 'pending'),
  );
  const unavailableUnitId =
    campaignRoute &&
    !isCampaignLoading &&
    (!campaignUnit || editorSource?.kind === 'refused')
      ? campaignRoute.unitId
      : null;
  const returnToCampaign = useCallback(() => {
    if (!campaignRoute) return;
    navigateToCampaignCustomizerReturn(
      nextRouter,
      buildCampaignCustomizerReturnHref(campaignRoute),
    );
  }, [campaignRoute, nextRouter]);

  return {
    campaignRoute,
    campaignSession,
    isCampaignLoading,
    isCampaignSyncPending,
    returnToCampaign,
    unavailableUnitId,
  };
}
