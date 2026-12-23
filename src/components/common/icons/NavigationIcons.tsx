/**
 * Navigation Icons
 *
 * SVG icon components used in the sidebar and layout navigation.
 * Extracted from Sidebar.tsx for reusability and maintainability.
 */

import Image from 'next/image';
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { SvgIcon, type IconSize } from '@/components/ui/SvgIcon';

// =============================================================================
// Brand Icons
// =============================================================================

/** @spec openspec/changes/compact-battle-header/specs/app-navigation/spec.md */
export function MekStationIcon({
  className = '',
  size = 20,
  decorative = false,
}: {
  className?: string;
  size?: number;
  decorative?: boolean;
}): React.ReactElement {
  return (
    <Image
      src={size > 20 ? '/icons/icon-128x128.png' : '/mekstation-logo-40.png'}
      alt={decorative ? '' : 'MekStation'}
      width={size}
      height={size}
      className={className}
      style={{ objectFit: 'contain' }}
    />
  );
}

// =============================================================================
// Navigation Icons
// =============================================================================

export function HomeIcon(): React.ReactElement {
  return (
    <SvgIcon fill="none" viewBox="0 0 24 24" stroke="currentColor" className="">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25"
      />
    </SvgIcon>
  );
}

export function MechIcon(): React.ReactElement {
  return <AppIcon name="mech" />;
}

export function BookIcon(): React.ReactElement {
  return (
    <SvgIcon fill="none" viewBox="0 0 24 24" stroke="currentColor" className="">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25"
      />
    </SvgIcon>
  );
}

export function CustomizerIcon(): React.ReactElement {
  return (
    <SvgIcon fill="none" viewBox="0 0 24 24" stroke="currentColor" className="">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z"
      />
    </SvgIcon>
  );
}

export function GearIcon(): React.ReactElement {
  return (
    <SvgIcon fill="none" viewBox="0 0 24 24" stroke="currentColor" className="">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
      />
    </SvgIcon>
  );
}

export function CompareIcon(): React.ReactElement {
  return (
    <SvgIcon fill="none" viewBox="0 0 24 24" stroke="currentColor" className="">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5"
      />
    </SvgIcon>
  );
}

// =============================================================================
// UI Control Icons
// =============================================================================

export function ChevronLeftIcon(): React.ReactElement {
  return <AppIcon name="chevron-left" />;
}

export function ChevronRightIcon(): React.ReactElement {
  return <AppIcon name="chevron-right" />;
}

export function GithubIcon(): React.ReactElement {
  return (
    <SvgIcon viewBox="0 0 24 24" fill="currentColor" className="">
      <path
        fillRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
        clipRule="evenodd"
      />
    </SvgIcon>
  );
}

/** Hamburger menu icon for mobile trigger */
export function HamburgerIcon(): React.ReactElement {
  return <AppIcon name="menu" />;
}

/** Close icon for mobile drawer */
export function CloseIcon(): React.ReactElement {
  return <AppIcon name="close" />;
}

/** Pilot icon - user with helmet visor */
export function PilotIcon(): React.ReactElement {
  return <AppIcon name="pilot" />;
}

// =============================================================================
// Gameplay Navigation Icons
// =============================================================================

/** Chevron down icon for expandable sections */
export function ChevronDownIcon({
  className = '',
  size,
}: {
  className?: string;
  size?: IconSize;
}): React.ReactElement {
  return <AppIcon name="chevron-down" className={className} size={size} />;
}

/** Force icon - users group for force management */
export function ForceIcon(): React.ReactElement {
  return <AppIcon name="force" />;
}

/** Campaign icon - flag for campaign management */
export function CampaignIcon(): React.ReactElement {
  return (
    <SvgIcon fill="none" viewBox="0 0 24 24" stroke="currentColor" className="">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 3v1.5M3 21v-6m0 0l2.77-.693a9 9 0 016.208.682l.108.054a9 9 0 006.086.71l3.114-.732a48.524 48.524 0 01-.005-10.499l-3.11.732a9 9 0 01-6.085-.711l-.108-.054a9 9 0 00-6.208-.682L3 4.5M3 15V4.5"
      />
    </SvgIcon>
  );
}

/** Encounter icon - crosshairs/target for encounter setup */
export function EncounterIcon(): React.ReactElement {
  return <AppIcon name="encounter" />;
}

/** Game icon - play button for active games */
export function GameIcon(): React.ReactElement {
  return <AppIcon name="play" />;
}

/** Timeline icon - clock for history/audit timeline */
export function TimelineIcon(): React.ReactElement {
  return <AppIcon name="clock" />;
}

/** Gameplay icon - game controller for gameplay section header */
export function GameplayIcon(): React.ReactElement {
  return (
    <SvgIcon fill="none" viewBox="0 0 24 24" stroke="currentColor" className="">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M14.25 6.087c0-.355.186-.676.401-.959.221-.29.349-.634.349-1.003 0-1.036-1.007-1.875-2.25-1.875s-2.25.84-2.25 1.875c0 .369.128.713.349 1.003.215.283.401.604.401.959v0a.64.64 0 01-.657.643 48.39 48.39 0 01-4.163-.3c.186 1.613.293 3.25.315 4.907a.656.656 0 01-.658.663v0c-.355 0-.676-.186-.959-.401a1.647 1.647 0 00-1.003-.349c-1.036 0-1.875 1.007-1.875 2.25s.84 2.25 1.875 2.25c.369 0 .713-.128 1.003-.349.283-.215.604-.401.959-.401v0c.31 0 .555.26.532.57a48.039 48.039 0 01-.642 5.056c1.518.19 3.058.309 4.616.354a.64.64 0 00.657-.643v0c0-.355-.186-.676-.401-.959a1.647 1.647 0 01-.349-1.003c0-1.035 1.008-1.875 2.25-1.875 1.243 0 2.25.84 2.25 1.875 0 .369-.128.713-.349 1.003-.215.283-.4.604-.4.959v0c0 .333.277.599.61.58a48.1 48.1 0 005.427-.63 48.05 48.05 0 00.582-4.717.532.532 0 00-.533-.57v0c-.355 0-.676.186-.959.401-.29.221-.634.349-1.003.349-1.035 0-1.875-1.007-1.875-2.25s.84-2.25 1.875-2.25c.37 0 .713.128 1.003.349.283.215.604.401.96.401v0a.656.656 0 00.658-.663 48.422 48.422 0 00-.37-5.36c-1.886.342-3.81.574-5.766.689a.578.578 0 01-.61-.58v0z"
      />
    </SvgIcon>
  );
}

/** Quick Game icon - lightning bolt for quick play */
export function QuickGameIcon(): React.ReactElement {
  return <AppIcon name="impact" />;
}
