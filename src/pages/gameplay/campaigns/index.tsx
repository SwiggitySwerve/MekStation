import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { useStore } from 'zustand';

import type { ICampaignListOmission } from '@/lib/campaign/persistence';
import type { ICampaignSummary } from '@/types/campaign/SerializedCampaign';

import { CampaignDeletionNotice } from '@/components/campaign/CampaignDeletionNotice';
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
import { useNextStepFocus } from '@/pages-modules/gameplay/campaigns/useNextStepFocus';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import {
  holdsForeignEdits,
  keptCampaigns,
} from '@/stores/campaign/campaignWindowCopies';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { ICampaign } from '@/types/campaign/Campaign';
import { formatCBills } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';
import { brokenRequest, readJson, sendRequest } from '@/utils/loadJson';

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
  nextStep: boolean;
  onClick: () => void;
  onAdoptSettled: (refused: boolean) => void;
}

const campaignPath = ({ id, solo }: CampaignListEntry): string =>
  solo ? soloOperationsPath(id) : `/gameplay/campaigns/${id}`;

/** One fact of a card, in the same place on every card. */
function CardFact({
  word,
  className = '',
  children,
}: {
  /** What the value is, for those who do not see its place or its unit. */
  readonly word?: string;
  readonly className?: string;
  readonly children: string;
}): React.ReactElement {
  return (
    <span
      title={word}
      className={`min-w-0 [overflow-wrap:anywhere] ${className}`}
    >
      {word && <span className="sr-only">{word}: </span>}
      {children}
    </span>
  );
}

/** The counts of a card. One this page cannot know is left out, never zero. */
function CardCounts({
  personnel,
  forces,
  missions,
}: Readonly<
  Record<'personnel' | 'forces' | 'missions', number | undefined>
>): React.ReactElement {
  return (
    <>
      {forces !== undefined && <CardFact>{plural(forces, 'Force')}</CardFact>}
      {missions !== undefined && (
        <CardFact>{plural(missions, 'Mission')}</CardFact>
      )}
      {/* Last, and in its own column: most cards do not know it. */}
      {personnel !== undefined && (
        <CardFact className="xl:col-start-6">{`${personnel} Personnel`}</CardFact>
      )}
    </>
  );
}

function CampaignCard({
  campaign,
  listed,
  checking,
  nextStep,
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
      // The arrow stays on the title's line, whatever stands below it.
      className="[&>svg]:top-7"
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

      <div className="text-text-theme-secondary grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:grid-cols-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,3fr)_repeat(3,minmax(0,2fr))]">
        <CardFact word="Date">
          {formatCampaignDate(campaign.currentDate)}
        </CardFact>
        <CardFact>{`Faction: ${factionName(campaign.factionId)}`}</CardFact>
        <CardFact word="Balance">
          {typeof campaign.balance === 'number'
            ? formatCBills(campaign.balance)
            : 'Funds not shown'}
        </CardFact>
        <CardCounts
          personnel={personnelCount}
          forces={campaign.forcesCount}
          missions={campaign.missionsCount}
        />
      </div>
      <CampaignAdoptionNotice
        id={campaign.id}
        offered={!!campaign.legacyUnadopted}
        listed={listed}
        checking={checking}
        primary={nextStep}
        onSettled={onAdoptSettled}
      />
    </Card>
  );
}

/** Only fill missing counts from the server record behind this list entry. */
function summaryToEntry(
  summary: ICampaignSummary,
  saved?: ICampaign,
): CampaignListEntry {
  return {
    solo: summary.solo,
    forcesCount: summary.solo?.forces ?? saved?.forces.size,
    missionsCount: summary.solo?.missions ?? saved?.missions.size,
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
    // A guest's copy need not have the host's funds.
    balance:
      campaign.coopSession?.mode === 'guest'
        ? undefined
        : campaign.finances.balance.amount,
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

/** What a failed read says under its title. */
const NO_LIST = 'The server did not send the list';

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
  // Left while the server did not have them.
  const [kept, setKept] = useState<ReturnType<typeof keptCampaigns>>([]);
  // A newly adopted campaign can lead the server list. Keep its confirmation
  // in place by remembering the order on screen when each refresh starts.
  const [refreshOrder, setRefreshOrder] = useState<ReadonlyMap<
    string,
    number
  > | null>(null);
  const [listAnswer, setListAnswer] = useState(refreshOrder);
  const [lastSave, setLastSave] = useState<{
    readonly id: string;
    readonly refused: boolean;
  } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const nextStepRef = useNextStepFocus(`${retrying}`);
  const [cleanupOwed, setCleanupOwed] = useState(false);
  const selection = useRef(0);
  const saved = useCampaignPersistenceStore((s) =>
    s.dirty ? null : s.lastPersistedCampaign,
  );
  const metadata = useCampaignPersistenceStore((s) => s.metadata);
  const summaryEntries = (campaignSummaries ?? []).map((summary) =>
    summaryToEntry(
      summary,
      saved?.id === summary.id &&
        metadata.instanceId &&
        metadata.instanceId === summary.instanceId &&
        metadata.lastSavedAt === summary.updatedAt
        ? saved
        : undefined,
    ),
  );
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
  // Sorted, so that opening one of them to adopt it moves no card.
  const onlyHere = [
    ...(hasStoreOnlyCampaign ? [campaign] : []).map((only) =>
      campaignToEntry(only, storeOnlyIsLegacy),
    ),
    ...kept.filter(({ id }) => id !== campaign?.id && !listed.has(id)),
  ].sort((a, b) => (a.id < b.id ? -1 : 1));
  const campaigns = [...summaryEntries, ...onlyHere];
  if (refreshOrder) {
    const position = ({ id }: CampaignListEntry) =>
      refreshOrder.get(id) ?? refreshOrder.size;
    campaigns.sort((a, b) => position(a) - position(b));
  }

  // Read with each list of the server, and when another campaign is opened: the
  // one left is put aside then. Before the paint, so no card is missing.
  const openId = campaign?.id;
  useLayoutEffect(() => {
    if (campaignSummaries !== null) setKept(keptCampaigns());
  }, [campaignSummaries, openId]);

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
        const response = await sendRequest(NO_LIST, '/api/campaigns');
        const summaries = await readJson<ICampaignSummary[]>(NO_LIST, response);
        const omitted = readCampaignListOmissionsFromResponse(response);
        if (!cancelled) {
          setCampaignSummaries(summaries);
          setCampaignListOmissions(omitted);
          setCampaignListError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setCampaignListError(
            error instanceof Error ? error.message : brokenRequest(NO_LIST),
          );
        }
      } finally {
        if (!cancelled) {
          setListAnswer(refreshOrder);
          setRetrying(false);
        }
      }
    }
    void loadCampaignSummaries();
    return () => {
      cancelled = true;
    };
  }, [refreshOrder]);

  const loadListAgain = () =>
    setRefreshOrder(new Map(campaigns.map(({ id }, index) => [id, index])));

  const handleCreateCampaign = useCallback(() => {
    selection.current++;
    router.push('/gameplay/campaigns/create');
  }, [router]);

  const handleCampaignClick = useCallback(
    async (campaign: CampaignListEntry) => {
      const selected = ++selection.current;
      const { dirty, loadCampaign } = useCampaignPersistenceStore.getState();
      // The open one is read again for edits another window left of it.
      const isActiveCampaign =
        store.getState().campaign?.id === campaign.id &&
        (dirty || !holdsForeignEdits(campaign.id));
      if (!campaign.solo && !isActiveCampaign) {
        const wanted = whileOpen(campaign.id);
        await loadCampaign(campaign.id);
        if (selection.current !== selected || !wanted()) return;
      }
      await router.push(campaignPath(campaign));
    },
    [router, store],
  );

  // SSR and the first client render both wait for the server's list. Only the
  // list waits: a new campaign can be started, or joined, meanwhile.
  const loading = campaignSummaries === null && !campaignListError;
  // Only a successful read can establish that there are no campaigns.
  const hasCards = !loading && campaigns.length > 0;
  const needsAttention = campaignListError || campaignListOmissions.length > 0;
  const isEmpty = !loading && !hasCards && !needsAttention;
  // A failed read without cards comes before New Campaign, also on a phone.
  const listFailed = !!campaignListError && !hasCards;
  // One filled button on the page: an unfinished co-op campaign to remove, then
  // Try Again, then Save, or Open on the campaign just saved. The card pressed
  // last keeps it; else the first that can be saved has it.
  const nextStep =
    cleanupOwed || campaignListError
      ? undefined
      : (campaigns.find(
          ({ id, legacyUnadopted }) =>
            id === lastSave?.id && (legacyUnadopted || listed.has(id)),
        ) ?? campaigns.find(({ legacyUnadopted }) => legacyUnadopted));
  const nextStepId =
    lastSave?.refused && nextStep?.id === lastSave.id
      ? undefined
      : nextStep?.id;
  const newCampaign = (
    <Button
      ref={campaignListError ? undefined : nextStepRef}
      variant={
        cleanupOwed || needsAttention || nextStepId ? 'secondary' : 'primary'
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
      subtitle={
        loading
          ? 'Loading campaigns…'
          : hasCards
            ? 'Select a campaign to open it, or start a new one.'
            : undefined
      }
      backLink="/gameplay"
      backLabel="Back to Gameplay"
      headerContent={isEmpty || listFailed ? undefined : newCampaign}
    >
      {/* Beside the list where there is room: a long list never hides it. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          {loading && (
            // As high as a card, so that little moves when the list arrives.
            <LoadingCards
              count={2}
              className="[&>div]:bg-surface-raised [&>div]:h-28 md:[&>div]:h-22"
            />
          )}
          {campaignListError && (
            <Notice
              tone={hasCards ? 'warning' : 'error'}
              title="Campaigns Could Not Be Loaded"
              className="mb-4"
              data-testid={hasCards ? undefined : 'campaigns-list-error'}
              action={
                <Button
                  ref={nextStepRef}
                  variant={cleanupOwed ? 'secondary' : 'primary'}
                  isLoading={retrying}
                  onClick={() => {
                    setRetrying(true);
                    loadListAgain();
                  }}
                >
                  Try Again
                </Button>
              }
            >
              <p>{campaignListError}</p>
              <p>
                {!hasCards
                  ? 'This did not change or delete any campaign.'
                  : campaignSummaries === null
                    ? 'Only the open campaign is shown.'
                    : 'The list below may be out of date.'}
              </p>
            </Notice>
          )}
          {listFailed && newCampaign}

          <CampaignDeletionNotice />
          <CampaignListOmissionsNotice omitted={campaignListOmissions} />

          {isEmpty && (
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
              message="Start a new campaign to lead your mercenary company through multi-mission operations."
              action={newCampaign}
              data-testid="campaigns-empty-state"
            />
          )}
          {hasCards && (
            <ul className="grid grid-cols-1 gap-4">
              {campaigns.map((campaign) => (
                <li key={campaign.id}>
                  <CampaignCard
                    campaign={campaign}
                    listed={listed.has(campaign.id)}
                    checking={listAnswer !== refreshOrder}
                    nextStep={campaign.id === nextStepId}
                    onClick={() => handleCampaignClick(campaign)}
                    onAdoptSettled={(refused) => {
                      setLastSave({ id: campaign.id, refused });
                      loadListAgain();
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <CampaignCoopEntryPanel onCleanupOwed={setCleanupOwed} />
      </div>
    </PageLayout>
  );
}
