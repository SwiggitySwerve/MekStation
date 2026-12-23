import { useRouter } from 'next/router';
/**
 * Campaigns List Page
 * Browse, search, and manage campaign configurations.
 *
 * @spec openspec/specs/campaign-system/spec.md
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import { useState, useCallback, useEffect } from 'react';
import { useStore } from 'zustand';

import type {
  CampaignListOmissionReason,
  ICampaignListOmission,
} from '@/lib/campaign/persistence';
import type { ICampaignSummary } from '@/types/campaign/SerializedCampaign';

import { plural } from '@/components/gameplay/soloDesk/roster/soloRosterModel';
import { PageLayout, Card, Button, EmptyState } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { readCampaignListOmissionsFromResponse } from '@/lib/campaign/persistence';
import { soloOperationsPath } from '@/lib/campaign/soloRoutes';
import { CampaignCoopEntryPanel } from '@/pages-modules/gameplay/campaigns/CampaignCoopEntryPanel';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { ICampaign } from '@/types/campaign/Campaign';

interface CampaignListEntry {
  readonly solo?: ICampaignSummary['solo'];
  readonly id: string;
  readonly name: string;
  readonly factionId: string;
  readonly currentDate: Date;
  readonly balance?: number;
  readonly forcesCount?: number;
  readonly missionsCount?: number;
  /**
   * A copy this browser is holding that the server does not list (D8).
   * Readable and playable, but unshareable until it is adopted.
   */
  readonly legacyUnadopted?: boolean;
}

interface CampaignCardProps {
  campaign: CampaignListEntry;
  onClick: () => void;
  onAdopt?: () => void;
}

function CampaignCard({
  campaign,
  onClick,
  onAdopt,
}: CampaignCardProps): React.ReactElement {
  // Per PR4 of `wire-iperson-hard-cutover`: roster store is the canonical
  // personnel source - no legacy `campaign.personnel.size` fallback.
  const personnelCount = useCampaignRosterStore(
    (s) => campaign.solo?.personnel ?? s.pilots.length,
  );
  return (
    <Card
      className="hover:border-accent/50 group cursor-pointer transition-all"
      onClick={onClick}
      data-testid={`campaign-card-${campaign.id}`}
    >
      <h3 className="text-text-theme-primary group-hover:text-accent mb-2 text-lg font-semibold transition-colors">
        {campaign.name}
      </h3>
      {campaign.solo && (
        <span className="text-accent mb-3 inline-block text-sm font-medium">
          Solo campaign battles
        </span>
      )}

      {campaign.legacyUnadopted && (
        <div
          className="mb-3 rounded border border-amber-700 bg-amber-900/20 p-2 text-xs text-amber-200"
          data-testid={`campaign-legacy-${campaign.id}`}
        >
          <p className="mb-2">
            Stored only in this browser. Adopt it onto this server to share it
            with other players.
          </p>
          <Button
            variant="secondary"
            data-testid={`campaign-adopt-${campaign.id}`}
            onClick={(event) => {
              // The card itself navigates; adopting is a different intent.
              event.stopPropagation();
              onAdopt?.();
            }}
          >
            Adopt
          </Button>
        </div>
      )}

      <p className="text-text-theme-secondary mb-3 text-sm">
        Faction: {campaign.factionId}
      </p>

      <p className="text-text-theme-secondary mb-4 text-sm">
        Date: {formatCampaignDate(campaign.currentDate)}
      </p>

      <div className="text-text-theme-secondary flex flex-wrap gap-4 text-sm">
        <span>{personnelCount} Personnel</span>
        <span>{plural(campaign.forcesCount ?? 0, 'Force')}</span>
        <span>{plural(campaign.missionsCount ?? 0, 'Mission')}</span>
        {typeof campaign.balance === 'number' && (
          <span>{campaign.balance.toLocaleString()} C-bills</span>
        )}
      </div>
    </Card>
  );
}

function summaryToEntry(summary: ICampaignSummary): CampaignListEntry {
  return {
    solo: summary.solo,
    forcesCount: summary.solo?.forces,
    missionsCount: summary.solo?.missions,
    id: summary.id,
    name: summary.name,
    factionId: summary.factionId,
    currentDate: new Date(summary.currentDate),
    balance: summary.balance,
  };
}

function campaignToEntry(
  campaign: ICampaign,
  legacyUnadopted = false,
): CampaignListEntry {
  return {
    id: campaign.id,
    name: campaign.name,
    factionId: campaign.factionId,
    currentDate: campaign.currentDate,
    legacyUnadopted,
    forcesCount: campaign.forces.size,
    missionsCount: campaign.missions.size,
  };
}

/**
 * Operator-facing label for a skipped list row. Copy must not imply
 * the campaign is missing from the server.
 */
function omissionReasonLabel(reason: CampaignListOmissionReason): string {
  switch (reason) {
    case 'corrupt':
      return 'unreadable record';
    case 'invalid_authority':
      return 'unreadable authority';
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

/**
 * Banner listing campaigns the server stored but could not project.
 * Healthy cards still render; this is the visible list-omission signal.
 */
function CampaignListOmissionsNotice({
  omitted,
}: {
  readonly omitted: readonly ICampaignListOmission[];
}): React.ReactElement | null {
  if (omitted.length === 0) {
    return null;
  }
  const details = omitted
    .map((entry) => `${entry.id} (${omissionReasonLabel(entry.reason)})`)
    .join(', ');
  return (
    <p
      className="mb-4 rounded-lg border border-amber-700 bg-amber-900/20 p-3 text-sm text-amber-200"
      data-testid="campaigns-list-omissions"
    >
      {omitted.length} stored campaign{omitted.length === 1 ? '' : 's'} could
      not be read and {omitted.length === 1 ? 'needs' : 'need'} repair:{' '}
      {details}. {omitted.length === 1 ? 'It still exists' : 'They still exist'}{' '}
      on the server.
    </p>
  );
}

export default function CampaignsListPage(): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();
  // Reactive subscription (mirrors RosterStateCards.tsx). The previous
  // render-time `store.getState().getCampaign()` read never re-rendered
  // when the store mutated after mount, so a campaign created via store
  // action (create flow, e2e fixture) never surfaced a campaign-card
  // until a full reload (e2e triage RC4).
  const campaign = useStore(store, (s) => s.campaign);
  const rehydratedCampaignId = useStore(store, (s) => s.rehydratedCampaignId);
  const [campaignSummaries, setCampaignSummaries] = useState<
    readonly ICampaignSummary[]
  >([]);
  const [campaignListError, setCampaignListError] = useState<string | null>(
    null,
  );
  const [campaignListOmissions, setCampaignListOmissions] = useState<
    readonly ICampaignListOmission[]
  >([]);
  const [isClient, setIsClient] = useState(false);
  const [listRetryToken, setListRetryToken] = useState(0);
  const summaryEntries = campaignSummaries.map(summaryToEntry);
  const hasStoreOnlyCampaign =
    campaign &&
    !campaignSummaries.some((summary) => summary.id === campaign.id);
  // The D8 offer surface: a campaign the browser rehydrated from storage
  // that the server's list does not contain. A campaign created this
  // session is also store-only for a moment, but it is new rather than
  // legacy and must keep its ordinary first save.
  const storeOnlyIsLegacy =
    hasStoreOnlyCampaign === true &&
    campaign !== null &&
    rehydratedCampaignId === campaign.id;
  const campaigns = hasStoreOnlyCampaign
    ? [...summaryEntries, campaignToEntry(campaign, storeOnlyIsLegacy)]
    : summaryEntries;

  // Hydration fix: flip to client AFTER mount so SSR + first client
  // render both see the loading state.
  useEffect(() => {
    setIsClient(true);
  }, []);

  useEffect(() => {
    if (!isClient) return;
    let cancelled = false;
    async function loadCampaignSummaries(): Promise<void> {
      try {
        const response = await fetch('/api/campaigns');
        if (!response.ok) {
          throw new Error(`server responded ${response.status}`);
        }
        const summaries = (await response.json()) as ICampaignSummary[];
        const omitted = readCampaignListOmissionsFromResponse(response);
        if (!cancelled) {
          setCampaignSummaries(summaries);
          setCampaignListOmissions(omitted);
          setCampaignListError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setCampaignListOmissions([]);
          setCampaignListError(
            error instanceof Error ? error.message : 'failed to load campaigns',
          );
        }
      }
    }
    void loadCampaignSummaries();
    return () => {
      cancelled = true;
    };
  }, [isClient, listRetryToken]);

  const handleCreateCampaign = useCallback(() => {
    router.push('/gameplay/campaigns/create');
  }, [router]);

  const handleCampaignClick = useCallback(
    async (campaign: CampaignListEntry) => {
      if (campaign.solo) {
        await router.push(soloOperationsPath(campaign.id));
        return;
      }
      const isActiveCampaign = store.getState().campaign?.id === campaign.id;
      if (!isActiveCampaign) {
        await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);
      }
      router.push(`/gameplay/campaigns/${campaign.id}`);
    },
    [router, store],
  );

  if (!isClient) {
    return (
      <PageLayout
        title="Campaigns"
        subtitle="Multi-mission operations with persistent roster and resources"
        maxWidth="wide"
      >
        <div className="animate-pulse">
          <Card className="mb-6 h-20">
            <div className="h-full" />
          </Card>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="h-64">
                <div className="h-full" />
              </Card>
            ))}
          </div>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title="Campaigns"
      subtitle="Multi-mission operations with persistent roster and resources"
      maxWidth="wide"
      headerContent={
        <Button
          variant="primary"
          onClick={handleCreateCampaign}
          data-testid="create-campaign-btn"
          leftIcon={
            <SvgIcon
              size="inline"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4v16m8-8H4"
              />
            </SvgIcon>
          }
        >
          New Campaign
        </Button>
      }
    >
      <CampaignCoopEntryPanel />

      {campaignListError && campaigns.length > 0 && (
        <p className="mb-4 rounded-lg border border-amber-700 bg-amber-900/20 p-3 text-sm text-amber-200">
          Stored campaign list could not refresh: {campaignListError}
        </p>
      )}

      <CampaignListOmissionsNotice omitted={campaignListOmissions} />

      {campaignListError && campaigns.length === 0 ? (
        // Per campaign-authority, "no campaigns" is a server-list claim the
        // client cannot make when the list request failed - a failed fetch
        // with an empty store must surface the failure, never the empty state.
        <EmptyState
          title="Campaign list unavailable"
          message={`The server campaign list could not be loaded: ${campaignListError}`}
          action={
            <Button
              variant="primary"
              onClick={() => setListRetryToken((token) => token + 1)}
            >
              Retry
            </Button>
          }
          data-testid="campaigns-list-error"
        />
      ) : campaigns.length === 0 && campaignListOmissions.length === 0 ? (
        <EmptyState
          icon={
            <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
              <SvgIcon
                size="feature"
                className="text-text-theme-muted h-8 w-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                />
              </SvgIcon>
            </div>
          }
          title="No campaigns yet"
          message="Start a new campaign to lead your mercenary company through multi-mission operations"
          action={
            <Button variant="primary" onClick={handleCreateCampaign}>
              Create First Campaign
            </Button>
          }
          data-testid="campaigns-empty-state"
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 pb-20 md:grid-cols-2 lg:grid-cols-3">
          {campaigns.map((campaign) => (
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              onClick={() => handleCampaignClick(campaign)}
              onAdopt={() => {
                void (async () => {
                  // Re-read the list afterwards: the server is what says
                  // whether the campaign is now held, not this click.
                  await useCampaignPersistenceStore
                    .getState()
                    .adoptLegacyCampaign();
                  setListRetryToken((token) => token + 1);
                })();
              }}
            />
          ))}
        </div>
      )}
    </PageLayout>
  );
}
