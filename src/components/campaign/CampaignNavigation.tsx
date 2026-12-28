/**
 * Campaign Navigation Tabs
 * Shared navigation component for campaign detail pages.
 *
 * The "Bays" group (Mech / Repair / Medical / Salvage) was added by
 * `add-campaign-bay-ui` (CP2a, design D1) — the four post-battle bay
 * surfaces share one navigation group so they read as a cohesive cluster.
 *
 * The "Command" group (Personnel & Hiring / Finances & Loans / Contract
 * Market) was added by `add-campaign-command-ui` (CP2b, design D1) — the
 * three command-tier surfaces share one navigation group so they read as
 * a cohesive management cluster, paralleling the Bays group.
 *
 * The "Co-op session" badge (`wire-coop-campaign-route` Wave 6.1, task
 * 2.5) shows when the campaign has a `coopSession` set, surfacing the
 * local user's role (Host / Guest) and the session's room code so it's
 * legible at a glance across every campaign sub-route.
 *
 * The GM Ledger tab exposes the campaign intervention control plane added by
 * `browser-campaign-gm-ledger`, where GM-only corrections can be previewed and
 * approved without exposing private reasoning to player-facing logs.
 *
 * On a phone the tabs fold into one button that names the current page, with
 * the way back to the campaign beside it in place of the breadcrumbs.
 */
import Link from 'next/link';

import type { ICoopSession } from '@/types/campaign/CoopSession';

import { CoopCredentialRenewal } from '@/components/campaign/coop/LocalSeatCredentialPanel';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon } from '@/components/ui/AppIcon';
import { buttonClasses } from '@/components/ui/Button';
import { SectionPicker, type SectionList } from '@/components/ui/SectionPicker';
import { canUseCampaignGmControls } from '@/lib/campaign/campaignAuthority';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';

import { campaignAvailabilitySentenceId } from './CampaignAvailabilityFooter';
import { CampaignBackupNotice } from './CampaignBackupNotice';
import { CampaignRepairNotice } from './CampaignRepair';
import { CampaignSaveIndicator } from './CampaignSaveIndicator';
import { CoopSessionEndedWatcher } from './coop/CoopSessionEndedWatcher';
import { PrivateActWatcher } from './coop/PrivateActWatcher';

/**
 * Identifier of the currently-active campaign page. The bay pages
 * (`mech-bay`, `repair-bay`, `medical-bay`, `salvage`) were added by CP2a;
 * the command pages (`hiring`, `finances`, `contract-market`) by CP2b.
 */
export type CampaignPageId =
  | 'dashboard'
  | 'personnel'
  | 'forces'
  | 'missions'
  | 'starmap'
  | 'mech-bay'
  | 'repair-bay'
  | 'medical-bay'
  | 'salvage'
  | 'hiring'
  | 'finances'
  | 'contract-market'
  | 'standing'
  | 'unit-market'
  | 'acquisitions'
  | 'prestige-morale'
  | 'options'
  | 'gm-ledger';

interface CampaignNavigationProps {
  campaignId: string;
  currentPage: CampaignPageId;
  /** Only the dashboard manages the live original. */
  deleteOriginal?: () => Promise<void>;
  /** The page has no tab of its own and stands below `currentPage`. */
  belowCurrentPage?: boolean;
  /** Show the complete co-op preview warning before the mission choices. */
  missionLaunch?: boolean;
  /**
   * Co-op session metadata. When set, the navigation renders the
   * "Co-op session" badge with the local user's role (Host / Guest)
   * and the session's room code (`wire-coop-campaign-route` task 2.5).
   * Absent on single-player campaigns.
   */
  coopSession?: ICoopSession;
}

interface NavTab {
  readonly id: CampaignPageId;
  readonly label: string;
  readonly href: string;
}

export function CampaignNavigation({
  campaignId,
  currentPage,
  deleteOriginal,
  belowCurrentPage = false,
  missionLaunch = false,
  coopSession,
}: CampaignNavigationProps): React.ReactElement {
  const hostsSession = useHostsCoopSession(coopSession);
  const canUseGmLedger = canUseCampaignGmControls(coopSession, hostsSession);
  const coopRole = hostsSession
    ? 'Host'
    : coopSession?.mode === 'guest'
      ? 'Guest'
      : null;
  const coopBadgeLabel = coopRole
    ? `Co-op session: ${coopRole}`
    : 'Co-op session';

  const tabs: readonly NavTab[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      href: `/gameplay/campaigns/${campaignId}`,
    },
    {
      id: 'personnel',
      label: 'Personnel',
      href: `/gameplay/campaigns/${campaignId}/personnel`,
    },
    {
      id: 'forces',
      label: 'Forces',
      href: `/gameplay/campaigns/${campaignId}/forces`,
    },
    {
      id: 'missions',
      label: 'Missions',
      href: `/gameplay/campaigns/${campaignId}/missions`,
    },
    // Starmap surface (`wire-starmap-into-campaign` Wave 6.4) — Inner
    // Sphere navigation + travel between star systems. Sits alongside
    // the other top-level surfaces so the player can jump into the
    // starmap without scrolling past the Bays / Command clusters.
    {
      id: 'starmap',
      label: 'Starmap',
      href: `/gameplay/campaigns/${campaignId}/starmap`,
    },
  ];

  // The "Bays" group — the four post-battle bay surfaces (CP2a, design D1).
  const bayTabs: readonly NavTab[] = [
    {
      id: 'mech-bay',
      label: 'Mech Bay',
      href: `/gameplay/campaigns/${campaignId}/mech-bay`,
    },
    {
      id: 'repair-bay',
      label: 'Repair Bay',
      href: `/gameplay/campaigns/${campaignId}/repair-bay`,
    },
    {
      id: 'medical-bay',
      label: 'Medical Bay',
      href: `/gameplay/campaigns/${campaignId}/medical-bay`,
    },
    {
      id: 'salvage',
      label: 'Salvage',
      href: `/gameplay/campaigns/${campaignId}/salvage`,
    },
  ];

  // The "Command" group — the three command-tier surfaces (CP2b, design D1).
  const commandTabs: readonly NavTab[] = [
    {
      id: 'hiring',
      label: 'Personnel & Hiring',
      href: `/gameplay/campaigns/${campaignId}/hiring`,
    },
    {
      id: 'finances',
      label: 'Finances & Loans',
      href: `/gameplay/campaigns/${campaignId}/finances`,
    },
    {
      id: 'contract-market',
      label: 'Contract Market',
      href: `/gameplay/campaigns/${campaignId}/contract-market`,
    },
    {
      id: 'standing',
      label: 'Faction Standing',
      href: `/gameplay/campaigns/${campaignId}/standing`,
    },
    {
      id: 'unit-market',
      label: 'Unit Market',
      href: `/gameplay/campaigns/${campaignId}/unit-market`,
    },
    {
      id: 'acquisitions',
      label: 'Acquisitions',
      href: `/gameplay/campaigns/${campaignId}/acquisitions`,
    },
    // The Prestige & Morale surface (CP3 — `add-campaign-refit-and-prestige`,
    // design D10) — a company-level read-only surface, grouped with the
    // other command-tier surfaces.
    {
      id: 'prestige-morale',
      label: 'Prestige & Morale',
      href: `/gameplay/campaigns/${campaignId}/prestige-morale`,
    },
    {
      id: 'options',
      label: 'Options',
      href: `/gameplay/campaigns/${campaignId}/options`,
    },
    ...(canUseGmLedger
      ? [
          {
            id: 'gm-ledger',
            label: 'GM Ledger',
            href: `/gameplay/campaigns/${campaignId}/gm-ledger`,
          } satisfies NavTab,
        ]
      : []),
  ];

  const pages = [...tabs, ...bayTabs, ...commandTabs];
  const position = pages.findIndex((tab) => tab.id === currentPage);

  const renderTab = (
    tab: NavTab,
    sections: SectionList,
    variant: 'primary' | 'menu' = 'primary',
  ): React.ReactElement => {
    const isActive = currentPage === tab.id;
    const primaryClassName = `flex items-center px-3 py-2 transition-colors max-sm:rounded-control max-sm:border-0 max-sm:text-sm sm:px-4 sm:py-3 pointer-coarse:min-h-11 ${
      isActive
        ? 'text-accent border-accent border-b-2 font-semibold max-sm:bg-accent/10'
        : 'text-text-theme-secondary hover:text-text-theme-primary font-normal'
    }`;
    const menuClassName = `flex items-center rounded-control px-3 py-2 text-sm pointer-coarse:min-h-11 transition-colors ${
      isActive
        ? 'bg-accent/10 text-accent font-semibold'
        : 'text-text-theme-secondary hover:bg-surface-raised hover:text-text-theme-primary font-normal'
    }`;

    return (
      <Link
        prefetch={false}
        key={tab.id}
        href={tab.href}
        onClick={() => {
          if (sections.open) sections.close();
        }}
        className={variant === 'primary' ? primaryClassName : menuClassName}
        aria-current={isActive ? 'page' : undefined}
      >
        {tab.label}
      </Link>
    );
  };

  const renderTabGroup = (
    label: string,
    testId: string,
    groupTabs: readonly NavTab[],
    sections: SectionList,
  ): React.ReactElement => {
    const isActive = groupTabs.some((tab) => tab.id === currentPage);

    return (
      <details
        className="group sm:relative"
        // The menu of a phone shows the pages under their group's name.
        open={sections.open || undefined}
        role="group"
        aria-label={label}
        key={label}
      >
        <summary
          aria-current={isActive ? 'true' : undefined}
          // A heading there, not a control.
          tabIndex={sections.open ? -1 : undefined}
          className={`rounded-control flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm transition-colors marker:content-none max-sm:pointer-events-none max-sm:bg-transparent max-sm:pb-0 max-sm:text-xs pointer-coarse:min-h-11 max-sm:pointer-coarse:min-h-0 [&::-webkit-details-marker]:hidden ${
            isActive
              ? 'bg-accent/10 text-accent font-semibold'
              : 'text-text-theme-secondary hover:bg-surface-raised hover:text-text-theme-primary font-normal'
          }`}
          data-testid={testId}
        >
          <span>{label}</span>
          <AppIcon
            name="chevron-down"
            size="inline"
            className="text-text-theme-secondary transition-transform group-open:rotate-180 max-sm:hidden"
          />
        </summary>
        <div className="border-edge-box bg-surface-base rounded-control absolute top-full left-0 z-30 mt-2 hidden min-w-56 flex-col gap-1 border p-2 shadow-lg group-open:flex max-sm:static max-sm:mt-0 max-sm:grid-cols-2 max-sm:gap-0 max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none max-sm:group-open:grid">
          {groupTabs.map((tab) => renderTab(tab, sections, 'menu'))}
        </div>
      </details>
    );
  };

  // Only the host saves; the card the badge opens is the host's too.
  const savesHere = coopSession?.mode !== 'guest';

  return (
    <div
      className={`border-edge-box relative border-b max-sm:border-0 ${missionLaunch ? 'mb-3' : 'mb-6 max-sm:mb-4'} ${savesHere && !missionLaunch ? 'pt-4 md:pointer-fine:pt-0' : ''}`}
    >
      {savesHere && (
        // The launch page reserves space only while a save needs attention.
        // Other pages keep their usual gap above navigation.
        <div
          className={
            missionLaunch ? 'flex justify-end' : 'absolute -top-6 right-0'
          }
        >
          <CampaignSaveIndicator
            withRecoveryNotice
            campaignId={campaignId}
            className="min-h-[44px] md:pointer-fine:min-h-6"
          />
        </div>
      )}
      <CoopSessionEndedWatcher coopSession={coopSession} />
      <PrivateActWatcher campaignId={campaignId} coopSession={coopSession} />
      {coopSession && (
        <CoopCredentialRenewal matchId={getCoopMatchId(coopSession)} />
      )}
      <CampaignRepairNotice
        campaignId={campaignId}
        deleteOriginal={canUseGmLedger ? deleteOriginal : undefined}
      />
      <nav
        className="relative flex flex-wrap items-center gap-1 pb-2 max-sm:gap-2 max-sm:pb-0"
        role="navigation"
        aria-label="Campaign sections"
      >
        {(currentPage !== 'dashboard' || belowCurrentPage) && (
          <Link
            prefetch={false}
            href={`/gameplay/campaigns/${campaignId}`}
            aria-label="Back to Campaign"
            className={`${buttonClasses()} sm:hidden`}
          >
            <AppIcon name="arrow-left" size="inline" />
            Campaign
          </Link>
        )}
        <SectionPicker
          label={pages[position]?.label ?? 'Choose section'}
          position={position + 1}
          total={pages.length}
          showPosition={false}
          className="max-sm:min-w-0 max-sm:flex-1 sm:contents"
        >
          {(sections) => (
            <div
              {...sections.props}
              className={`${sections.className} [--section-list-height:70dvh] sm:contents`}
            >
              <div className="contents max-sm:grid max-sm:shrink-0 max-sm:grid-cols-2">
                {tabs.map((tab) => renderTab(tab, sections))}
              </div>

              {/* "Bays" group — visually separated, semantically labelled. */}
              {renderTabGroup(
                'Bays',
                'campaign-nav-bays-group',
                bayTabs,
                sections,
              )}

              {/* "Command" group — visually separated, semantically labelled. */}
              {renderTabGroup(
                'Command',
                'campaign-nav-command-group',
                commandTabs,
                sections,
              )}
            </div>
          )}
        </SectionPicker>

        {/*
         * "Co-op session" badge — only rendered when a coopSession is set
         * (`wire-coop-campaign-route` task 2.5). Surfaces the local user's
         * role and the session's room code at a glance, legible from every
         * campaign sub-route. "Host" and the room code show only when
         * `useHostsCoopSession` says so; a host-mode record opened by
         * anyone else shows no role. Single-player campaigns
         * MUST not render this badge (spec scenario "Single-player campaign
         * mounts neither co-op surface").
         */}
        {coopSession ? (
          <span
            className={
              missionLaunch
                ? 'text-text-theme-primary ml-auto inline-flex flex-wrap items-baseline gap-x-3 text-sm font-semibold max-sm:basis-full'
                : 'border-accent text-accent bg-surface-deep/60 rounded-control ml-auto inline-flex items-center border px-1 py-1 text-xs leading-4 font-semibold tracking-normal uppercase max-sm:order-first max-sm:ml-0 max-sm:basis-full sm:px-3 sm:tracking-wider'
            }
            data-testid="coop-session-badge"
            aria-label={coopBadgeLabel}
          >
            {coopBadgeLabel}
            {hostsSession && coopSession.roomCode ? (
              <span className="text-text-theme-secondary">
                {missionLaunch && 'Room Code '}
                <span
                  className={
                    missionLaunch
                      ? 'text-text-theme-primary font-mono'
                      : 'ml-1 font-mono normal-case sm:ml-2'
                  }
                  data-testid="coop-session-room-code"
                >
                  {coopSession.roomCode}
                </span>
              </span>
            ) : null}
            {!missionLaunch && (
              <span className="ml-1 inline-flex sm:hidden">
                <ModeAvailabilityNotice
                  mode="coop"
                  compact
                  inlineBadge
                  describedBy={campaignAvailabilitySentenceId(campaignId)}
                />
              </span>
            )}
          </span>
        ) : null}
      </nav>
      {coopSession && (
        <div className={missionLaunch ? undefined : 'hidden sm:block'}>
          <ModeAvailabilityNotice mode="coop" />
        </div>
      )}
      {currentPage !== 'options' && (
        <CampaignBackupNotice campaignId={campaignId} />
      )}
    </div>
  );
}
