/**
 * Campaign Navigation Tabs
 * Shared navigation component for campaign detail pages.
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

/** Identifier of the currently-active campaign page. */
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
  /** Shared Access supplies the warning on the dashboard at every width. */
  availabilityInPage?: boolean;
  /** The page's save bar stands right below and shows the save state. */
  saveStatusInPage?: boolean;
  /**
   * Co-op session metadata. When set, the navigation renders the
   * "Co-op session" badge with the local user's role (Host / Guest)
   * and the session's room code.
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
  availabilityInPage = false,
  saveStatusInPage = false,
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
  const showRoomLabel = missionLaunch || availabilityInPage;

  const base = `/gameplay/campaigns/${campaignId}`;
  // Each page's path ends in its ID; the dashboard is the campaign itself.
  const navTab = (id: CampaignPageId, label: string): NavTab => ({
    id,
    label,
    href: id === 'dashboard' ? base : `${base}/${id}`,
  });

  const tabs: readonly NavTab[] = [
    navTab('dashboard', 'Dashboard'),
    navTab('personnel', 'Personnel'),
    navTab('forces', 'Forces'),
    navTab('missions', 'Missions'),
    navTab('starmap', 'Starmap'),
  ];

  const bayTabs: readonly NavTab[] = [
    navTab('mech-bay', 'Mech Bay'),
    navTab('repair-bay', 'Repair Bay'),
    navTab('medical-bay', 'Medical Bay'),
    navTab('salvage', 'Salvage'),
  ];

  const commandTabs: readonly NavTab[] = [
    navTab('hiring', 'Personnel & Hiring'),
    navTab('finances', 'Finances & Loans'),
    navTab('contract-market', 'Contract Market'),
    navTab('standing', 'Faction Standing'),
    navTab('unit-market', 'Unit Market'),
    navTab('acquisitions', 'Acquisitions'),
    navTab('prestige-morale', 'Prestige & Morale'),
    navTab('options', 'Options'),
    ...(canUseGmLedger ? [navTab('gm-ledger', 'GM Ledger')] : []),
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
      className={`border-edge-box relative border-b max-sm:border-0 ${missionLaunch ? 'mb-3' : 'mb-6 max-sm:mb-4'} ${savesHere && !missionLaunch && !saveStatusInPage ? 'pt-4 md:pointer-fine:pt-0' : ''}`}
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
            announceOnly={saveStatusInPage}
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

              {renderTabGroup(
                'Bays',
                'campaign-nav-bays-group',
                bayTabs,
                sections,
              )}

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
         * "Co-op session" badge — only rendered when a coopSession is set.
         * Surfaces the local user's role and the session's room code at a
         * glance. "Host" and the room code show only when
         * `useHostsCoopSession` says so; a host-mode record opened by
         * anyone else shows no role.
         */}
        {coopSession ? (
          <span
            className={
              showRoomLabel
                ? `text-text-theme-primary ml-auto inline-flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm font-semibold max-sm:basis-full ${availabilityInPage ? 'max-sm:order-first max-sm:ml-0' : ''}`
                : 'border-accent text-accent bg-surface-deep/60 rounded-control ml-auto inline-flex items-center border px-1 py-1 text-xs leading-4 font-semibold tracking-normal uppercase max-sm:order-first max-sm:ml-0 max-sm:basis-full sm:px-3 sm:tracking-wider'
            }
            data-testid="coop-session-badge"
            aria-label={coopBadgeLabel}
          >
            {coopBadgeLabel}
            {hostsSession && coopSession.roomCode ? (
              <span className="text-text-theme-secondary">
                {showRoomLabel && 'Room Code '}
                <span
                  className={
                    showRoomLabel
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
              <span
                className={`ml-1 inline-flex ${availabilityInPage ? '' : 'sm:hidden'}`}
              >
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
      {coopSession && !availabilityInPage && (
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
