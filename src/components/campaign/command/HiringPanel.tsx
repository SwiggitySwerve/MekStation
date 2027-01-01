/** The panel changes nothing: hiring is a callback the page owns. */

import Link from 'next/link';
import React from 'react';
import { useStore } from 'zustand';

import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import { CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Badge, Button, buttonClasses, EmptyState } from '@/components/ui';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import { hiringPrice } from '@/lib/campaign/markets/offerLifecycle';
import { isPersonnelMarketEnabled } from '@/lib/campaign/markets/personnelMarket';
import { supportSkillText } from '@/lib/campaign/personnel/supportSkills';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import {
  CampaignPersonnelRole,
  getRoleCategory,
} from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { titleWords } from '@/utils/formatting/titleWords';

/** Better-trained recruits read greener; green and unknown levels amber. */
const EXPERIENCE_VARIANT: Readonly<
  Record<string, 'emerald' | 'sky' | 'slate' | 'amber'>
> = {
  elite: 'emerald',
  veteran: 'sky',
  regular: 'slate',
  green: 'amber',
};

interface CandidateCardProps {
  /** The personnel-market offer for this candidate. */
  readonly offer: IPersonnelMarketOffer;
  /** Hire callback — invoked with the offer id. */
  readonly onHire: (offerId: string) => void;
  /** True while a hire for this candidate is in flight. */
  readonly isHiring: boolean;
  readonly blockedReason?: string;
  /** What the hire costs now; 0 reads "Free". */
  readonly price: number;
}

/** The headings the market is read under, in the order shown. */
const ROLE_GROUPS = [
  'MechWarriors',
  'Other Combat Crew',
  'Technicians',
  'Medical',
  'Administrators',
  'Civilians',
] as const;

/** The heading one role stands under. */
function roleGroup(role: CampaignPersonnelRole): (typeof ROLE_GROUPS)[number] {
  if (
    role === CampaignPersonnelRole.PILOT ||
    role === CampaignPersonnelRole.LAM_PILOT
  )
    return 'MechWarriors';
  const category = getRoleCategory(role);
  if (category === 'combat') return 'Other Combat Crew';
  if (category === 'civilian') return 'Civilians';
  if (
    role === CampaignPersonnelRole.DOCTOR ||
    role === CampaignPersonnelRole.MEDIC
  )
    return 'Medical';
  return role.startsWith('Admin') ? 'Administrators' : 'Technicians';
}

/**
 * One personnel-market candidate: role and skills, then hire cost, experience
 * and the hire button in the same columns in every row.
 */
function CandidateCard({
  offer,
  onHire,
  isHiring,
  blockedReason,
  price,
}: CandidateCardProps): React.ReactElement {
  // An offer stores one number for every support job; what the person can do
  // follows from their job and experience once they are hired.
  const skillSummary =
    supportSkillText(recruitRosterEntry(offer, new Date(0))) ??
    Object.entries(offer.skills)
      .map(([skill, level]) => `${titleWords(skill)} ${level}`)
      .join(' / ');

  return (
    <CampaignRow
      title={offer.name}
      data-testid={`candidate-card-${offer.id}`}
      facts={
        <>
          <span>{offer.role}</span>
          <span data-testid={`candidate-skills-${offer.id}`}>
            {skillSummary || 'No skills listed'}
          </span>
        </>
      }
      actions={
        <>
          <span className="flex w-20 justify-start sm:justify-center">
            <Badge
              variant={EXPERIENCE_VARIANT[offer.experienceLevel] ?? 'amber'}
              data-testid={`candidate-traits-${offer.id}`}
            >
              {titleWords(offer.experienceLevel)}
            </Badge>
          </span>
          <span
            className="text-text-theme-primary w-32 text-right text-sm font-semibold tabular-nums"
            title="Hire cost"
            data-testid={`candidate-salary-${offer.id}`}
          >
            <span className="sr-only">Hire cost: </span>
            {price === 0 ? 'Free' : new Money(price).format()}
          </span>
          <Button
            type="button"
            onClick={() => onHire(offer.id)}
            disabled={isHiring || !!blockedReason}
            title={blockedReason}
            aria-describedby={
              blockedReason ? 'market-blocked-reason' : undefined
            }
            data-testid={`candidate-hire-${offer.id}`}
          >
            {isHiring ? 'Hiring…' : 'Hire'}
          </Button>
        </>
      }
    />
  );
}

export interface HiringPanelProps {
  /** The personnel-market candidate pool. */
  readonly candidates: readonly IPersonnelMarketOffer[];
  /** Hire callback — invoked with the offer id of the chosen candidate. */
  readonly onHire: (offerId: string) => void;
  /** Offer id of a hire currently in flight, if any. */
  readonly hiringOfferId?: string | null;
  readonly blockedReason?: string;
  /** Where days are advanced; without it the empty market has no link. */
  readonly campaignHref?: string;
  /** Nobody applies on a journey, so the empty market says when they will. */
  readonly isTravelling?: boolean;
  /** Few people live here, so days alone bring few recruits. */
  readonly isRare?: boolean;
  /** Nobody lives here, so the empty market leads to the star map. */
  readonly isUninhabited?: boolean;
}

/**
 * The Personnel & Hiring panel: the personnel market under one heading per
 * kind of work, alike roles together. Renders an empty state when the market
 * has no candidates this cycle (empty, not an error).
 */
export function HiringPanel({
  candidates,
  onHire,
  hiringOfferId,
  blockedReason,
  campaignHref,
  isTravelling,
  isRare,
  isUninhabited,
}: HiringPanelProps): React.ReactElement {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const options = campaign?.options;

  if (
    candidates.length === 0 &&
    campaignHref &&
    !(campaign && isPersonnelMarketEnabled(campaign))
  ) {
    return (
      <EmptyState
        title="Hiring Is Off"
        message="Nobody applies in this campaign until its Hiring Market option is on."
        action={
          <HostOnly>
            <Link
              prefetch={false}
              href={`${campaignHref}/options`}
              className={buttonClasses('primary')}
            >
              Options
            </Link>
          </HostOnly>
        }
        data-testid="command-empty"
      />
    );
  }

  if (candidates.length === 0) {
    return (
      <EmptyState
        title="No Candidates on the Market"
        message={
          <>
            {isTravelling
              ? 'New recruits arrive once the company lands.'
              : isRare
                ? isUninhabited
                  ? 'Travel to a bigger world to find more.'
                  : 'New recruits are rare here.'
                : 'New recruits arrive as days pass.'}
            <HostOnly>
              {isTravelling
                ? ' Advance the campaign to get there.'
                : !isUninhabited && ' Advance the campaign to find them.'}
            </HostOnly>
          </>
        }
        action={
          campaignHref && (
            <HostOnly>
              <Link
                prefetch={false}
                href={isUninhabited ? `${campaignHref}/starmap` : campaignHref}
                className={buttonClasses('primary')}
              >
                {isUninhabited ? 'Go to the Starmap' : 'Go to the Dashboard'}
              </Link>
            </HostOnly>
          )
        }
        data-testid="command-empty"
      />
    );
  }

  return (
    <div className="space-y-4" data-testid="hiring-panel-grid">
      {ROLE_GROUPS.map((group) => {
        const members = candidates
          .filter((offer) => roleGroup(offer.role) === group)
          .sort(
            (a, b) => a.role.localeCompare(b.role) || b.hireCost - a.hireCost,
          );
        if (members.length === 0) return null;
        return (
          <section key={group} className="space-y-2">
            <h2 className="text-text-theme-primary text-card">
              {group} ({members.length})
            </h2>
            <ul className="space-y-2">
              {members.map((offer) => (
                <CandidateCard
                  key={offer.id}
                  offer={offer}
                  onHire={onHire}
                  isHiring={hiringOfferId === offer.id}
                  blockedReason={blockedReason}
                  price={hiringPrice(options, offer)}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
