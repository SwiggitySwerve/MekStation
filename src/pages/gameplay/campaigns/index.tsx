import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState, useCallback, useEffect, useRef } from 'react';
import { useStore } from 'zustand';

import type { ICampaignListOmission } from '@/lib/campaign/persistence';
import type { ICampaignSummary } from '@/types/campaign/SerializedCampaign';

import { CampaignDeletionNotice } from '@/components/campaign/CampaignDeletionNotice';
import { CampaignFact } from '@/components/campaign/CampaignRow';
import {
  Badge,
  PageLayout,
  Card,
  cardLinkClasses,
  Button,
  EmptyState,
  LoadingCards,
  Notice,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { factionName } from '@/lib/campaign/factionName';
import { readCampaignListOmissionsFromResponse } from '@/lib/campaign/persistence';
import { soloOperationsPath } from '@/lib/campaign/soloRoutes';
import { CampaignAdoptionNotice } from '@/pages-modules/gameplay/campaigns/CampaignAdoptionNotice';
import { CampaignCoopEntryPanel } from '@/pages-modules/gameplay/campaigns/CampaignCoopEntryPanel';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import { keptCampaigns } from '@/stores/campaign/campaignWindowCopies';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { ICampaign } from '@/types/campaign/Campaign';
import { formatCBills } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';
import { requestOk } from '@/utils/loadJson';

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
  listed: boolean;
  checking: boolean;
  onClick: () => void;
  onAdoptSettled: () => void;
}

const campaignPath = ({ id, solo }: CampaignListEntry): string =>
  solo ? soloOperationsPath(id) : `/gameplay/campaigns/${id}`;

function CampaignCard({
  campaign,
  listed,
  checking,
  onClick,
  onAdoptSettled,
}: CampaignCardProps): React.ReactElement {
  const readOnly = useCampaignDamageStore(
    ({ damaged }) => !!damaged[campaign.id],
  );
  // Per PR4 of `wire-iperson-hard-cutover`: roster store is the canonical
  // personnel source - no legacy `campaign.personnel.size` fallback.
  // The roster store holds only the open campaign; no other count is known.
  const personnelCount = useCampaignRosterStore(
    (s) =>
      campaign.solo?.personnel ??
      (s.campaignId === campaign.id ? s.pilots.length : undefined),
  );
  return (
    <Card
      variant="interactive"
      className="flex h-full flex-col"
      onClick={onClick}
      data-testid={`campaign-card-${campaign.id}`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-text-theme-primary text-card min-w-0 [overflow-wrap:anywhere]">
          {/* Covers the card. The card opens the campaign itself, because it
              loads the save first; a new tab follows the link. */}
          <Link
            prefetch={false}
            href={campaignPath(campaign)}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey || event.shiftKey)
                event.stopPropagation();
              else event.preventDefault();
            }}
            className={`${cardLinkClasses} decoration-edge-press group-hover:decoration-accent underline underline-offset-4`}
          >
            {campaign.name}
          </Link>
        </h2>
        {readOnly && <Badge variant="warning">Read Only</Badge>}
        {campaign.solo && <Badge variant="amber">Solo Campaign Battles</Badge>}
      </div>

      <div className="text-text-theme-secondary flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <CampaignFact icon="calendar" word="Date">
          {formatCampaignDate(campaign.currentDate)}
        </CampaignFact>
        <span>Faction: {factionName(campaign.factionId)}</span>
        {typeof campaign.balance === 'number' && (
          <CampaignFact icon="c-bills" word="Balance">
            {formatCBills(campaign.balance)}
          </CampaignFact>
        )}
        {personnelCount !== undefined && (
          <span>{personnelCount} Personnel</span>
        )}
        {campaign.forcesCount !== undefined && (
          <span>{plural(campaign.forcesCount, 'Force')}</span>
        )}
        {campaign.missionsCount !== undefined && (
          <span>{plural(campaign.missionsCount, 'Mission')}</span>
        )}
      </div>
      <CampaignAdoptionNotice
        id={campaign.id}
        offered={!!campaign.legacyUnadopted}
        listed={listed}
        checking={checking}
        onSettled={onAdoptSettled}
      />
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
 * Banner listing campaigns the server stored but could not project.
 * Healthy cards still render. An omitted record may simply need an update.
 * @spec docs/OWNER-DECISIONS.md#shared-history-and-repair
 */
function CampaignListOmissionsNotice({
  omitted,
}: {
  readonly omitted: readonly ICampaignListOmission[];
}): React.ReactElement | null {
  if (omitted.length === 0) {
    return null;
  }
  return (
    <Notice
      tone="warning"
      className="mb-4"
      data-testid="campaigns-list-omissions"
      action={
        <ul className="grid w-full gap-2 xl:grid-cols-2">
          {omitted.map(({ id, name }) => (
            <li key={id}>
              <Link
                href={`/gameplay/campaigns/${encodeURIComponent(id)}`}
                prefetch={false}
                aria-label={name || 'Unnamed Campaign'}
                className="border-edge-press hover:bg-surface-raised rounded-control flex h-full min-h-11 items-center justify-between gap-2 border px-2 py-1 md:pointer-fine:min-h-8"
              >
                <span className="text-card min-w-0 [overflow-wrap:anywhere]">
                  {name || 'Unnamed Campaign'}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  Check Save <AppIcon name="arrow-right" size="inline" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      }
    >
      <h2 className="text-card">Needs Attention ({omitted.length})</h2>
    </Notice>
  );
}

export default function CampaignsListPage(): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();
  const campaign = useStore(store, (s) => s.campaign);
  const rehydratedCampaignId = useStore(store, (s) => s.rehydratedCampaignId);
  const [campaignSummaries, setCampaignSummaries] = useState<
    readonly ICampaignSummary[] | null
  >(null);
  const blocked = useCampaignDamageStore(({ damaged }) =>
    campaign ? !!damaged[campaign.id] : false,
  );
  const [campaignListError, setCampaignListError] = useState<string | null>(
    null,
  );
  const [campaignListOmissions, setCampaignListOmissions] = useState<
    readonly ICampaignListOmission[]
  >([]);
  // Left while the server did not have them; read together with its list.
  const [kept, setKept] = useState<ReturnType<typeof keptCampaigns>>([]);
  const [listRetryToken, setListRetryToken] = useState(0);
  const [listAnswer, setListAnswer] = useState(0);
  const selection = useRef(0);
  const summaryEntries = (campaignSummaries ?? []).map(summaryToEntry);
  const listed = new Set(
    [...summaryEntries, ...campaignListOmissions].map(({ id }) => id),
  );
  const hasStoreOnlyCampaign = campaign !== null && !listed.has(campaign.id);
  // The D8 offer surface: a campaign the browser rehydrated from storage
  // that the server's list does not contain. A campaign created this
  // session is also store-only for a moment, but it is new rather than
  // legacy and must keep its ordinary first save.
  const storeOnlyIsLegacy =
    campaignSummaries !== null &&
    !campaignListError &&
    !blocked &&
    hasStoreOnlyCampaign &&
    rehydratedCampaignId === campaign.id;
  const campaigns = [
    ...summaryEntries,
    ...(hasStoreOnlyCampaign ? [campaign] : []).map((only) =>
      campaignToEntry(only, storeOnlyIsLegacy),
    ),
    ...kept.filter(({ id }) => id !== campaign?.id && !listed.has(id)),
  ];

  // A read can finish after another card was chosen or the list was left.
  useEffect(
    () => () => {
      selection.current++;
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    async function loadCampaignSummaries(): Promise<void> {
      try {
        const response = await requestOk(
          'The campaigns could not be loaded',
          '/api/campaigns',
        );
        const summaries = (await response.json()) as ICampaignSummary[];
        const omitted = readCampaignListOmissionsFromResponse(response);
        if (!cancelled) {
          setCampaignSummaries(summaries);
          setKept(keptCampaigns());
          setCampaignListOmissions(omitted);
          setCampaignListError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setCampaignListError(
            error instanceof Error ? error.message : 'failed to load campaigns',
          );
        }
      } finally {
        if (!cancelled) setListAnswer(listRetryToken);
      }
    }
    void loadCampaignSummaries();
    return () => {
      cancelled = true;
    };
  }, [listRetryToken]);

  const loadListAgain = () => setListRetryToken((token) => token + 1);

  const handleCreateCampaign = useCallback(() => {
    selection.current++;
    router.push('/gameplay/campaigns/create');
  }, [router]);

  const handleCampaignClick = useCallback(
    async (campaign: CampaignListEntry) => {
      const selected = ++selection.current;
      const isActiveCampaign = store.getState().campaign?.id === campaign.id;
      if (!campaign.solo && !isActiveCampaign) {
        const wanted = whileOpen(campaign.id);
        await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);
        if (selection.current !== selected || !wanted()) return;
      }
      await router.push(campaignPath(campaign));
    },
    [router, store],
  );

  // SSR and the first client render both wait for the server's list.
  if (campaignSummaries === null && !campaignListError) {
    return (
      <PageLayout
        title="Campaigns"
        subtitle="Loading campaigns…"
        backLink="/gameplay"
        backLabel="Back to Gameplay"
      >
        <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
          <LoadingCards />
        </div>
      </PageLayout>
    );
  }

  const isEmpty =
    campaigns.length === 0 &&
    campaignListOmissions.length === 0 &&
    !campaignListError;
  const newCampaign = (
    <Button
      variant={
        campaignListError || campaignListOmissions.length
          ? 'secondary'
          : 'primary'
      }
      onClick={handleCreateCampaign}
      data-testid="create-campaign-btn"
      leftIcon={<AppIcon name="add" size="inline" />}
    >
      New Campaign
    </Button>
  );

  return (
    <PageLayout
      title="Campaigns"
      subtitle="Select a campaign to open it, or start a new one."
      backLink="/gameplay"
      backLabel="Back to Gameplay"
      headerContent={isEmpty ? undefined : newCampaign}
    >
      {/* Beside the list where there is room: a long list never hides it. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          {campaignListError && campaigns.length > 0 && (
            <Notice
              tone="warning"
              title="Server Campaigns Unavailable"
              className="mb-4"
              action={
                <Button variant="primary" onClick={loadListAgain}>
                  Try Again
                </Button>
              }
            >
              {campaignListError}
            </Notice>
          )}

          <CampaignDeletionNotice />
          <CampaignListOmissionsNotice omitted={campaignListOmissions} />

          {campaignListError && campaigns.length === 0 ? (
            // Per campaign-authority, "no campaigns" is a server-list claim the
            // client cannot make when the list request failed - a failed fetch
            // with an empty store must surface the failure, never the empty state.
            <Notice
              title="Campaign List Unavailable"
              action={
                <Button variant="primary" onClick={loadListAgain}>
                  Try Again
                </Button>
              }
              data-testid="campaigns-list-error"
            >
              {campaignListError}
            </Notice>
          ) : isEmpty ? (
            <EmptyState
              icon={
                <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
                  <AppIcon
                    name="campaign"
                    size="feature"
                    className="text-text-theme-muted"
                  />
                </div>
              }
              title="No Campaigns Yet"
              message="Start a new campaign to lead your mercenary company through multi-mission operations"
              action={newCampaign}
              data-testid="campaigns-empty-state"
            />
          ) : (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {campaigns.map((campaign) => (
                <li key={campaign.id}>
                  <CampaignCard
                    campaign={campaign}
                    listed={listed.has(campaign.id)}
                    checking={listAnswer !== listRetryToken}
                    onClick={() => handleCampaignClick(campaign)}
                    onAdoptSettled={loadListAgain}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <CampaignCoopEntryPanel />
      </div>
    </PageLayout>
  );
}
