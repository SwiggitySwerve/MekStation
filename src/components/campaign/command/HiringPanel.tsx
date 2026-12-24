/**
 * Hiring Panel
 *
 * The Personnel & Hiring surface (CP2b — `add-campaign-command-ui`,
 * design D2). Renders the current personnel-market candidate pool — one
 * row per candidate showing role, skills, hire cost (salary), and the
 * experience-level trait — with a hire action per candidate.
 *
 * The panel owns NO mutation: the hire action is a callback the page
 * wires to `campaignCommandActions.hireCandidate`, which routes through
 * the existing personnel-management hiring logic.
 *
 * @module components/campaign/command/HiringPanel
 */

import React from 'react';

import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, EmptyState } from '@/components/ui';
import { Money } from '@/types/campaign/Money';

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
}

/**
 * One personnel-market candidate — role, skills, salary, and the experience
 * trait, with a hire button.
 */
function CandidateCard({
  offer,
  onHire,
  isHiring,
  blockedReason,
}: CandidateCardProps): React.ReactElement {
  // The candidate skill set is a `{ skill: level }` record — flatten it
  // into "gunnery 3 / piloting 4" for display.
  const skillSummary = Object.entries(offer.skills)
    .map(([skill, level]) => `${skill} ${level}`)
    .join(' / ');

  return (
    <CampaignRow
      title={offer.name}
      data-testid={`candidate-card-${offer.id}`}
      facts={
        <>
          <span>{offer.role}</span>
          <span
            className="font-mono"
            data-testid={`candidate-skills-${offer.id}`}
          >
            {skillSummary || 'No skills listed'}
          </span>
          <CampaignFact
            icon="money"
            word="Hire cost"
            data-testid={`candidate-salary-${offer.id}`}
          >
            {new Money(offer.hireCost).format()}
          </CampaignFact>
        </>
      }
      actions={
        <>
          <Badge
            variant={EXPERIENCE_VARIANT[offer.experienceLevel] ?? 'amber'}
            data-testid={`candidate-traits-${offer.id}`}
          >
            {offer.experienceLevel}
          </Badge>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onHire(offer.id)}
            disabled={isHiring || !!blockedReason}
            title={blockedReason}
            data-testid={`candidate-hire-${offer.id}`}
          >
            {isHiring ? 'Hiring…' : 'Hire'}
          </Button>
        </>
      }
    />
  );
}

// =============================================================================
// Panel
// =============================================================================

export interface HiringPanelProps {
  /** The personnel-market candidate pool. */
  readonly candidates: readonly IPersonnelMarketOffer[];
  /** Hire callback — invoked with the offer id of the chosen candidate. */
  readonly onHire: (offerId: string) => void;
  /** Offer id of a hire currently in flight, if any. */
  readonly hiringOfferId?: string | null;
  readonly blockedReason?: string;
}

/**
 * The Personnel & Hiring panel — a candidate grid over the personnel
 * market. Renders an empty state when the market has no candidates this
 * cycle (design D7 — empty, not error).
 */
export function HiringPanel({
  candidates,
  onHire,
  hiringOfferId,
  blockedReason,
}: HiringPanelProps): React.ReactElement {
  if (candidates.length === 0) {
    return (
      <EmptyState
        title="No Candidates on the Market"
        message="The personnel market has no recruits this cycle. Advance the day to refresh the hiring pool."
        data-testid="command-empty"
      />
    );
  }

  return (
    <div className="space-y-3" data-testid="hiring-panel-grid">
      {candidates.map((offer) => (
        <CandidateCard
          key={offer.id}
          offer={offer}
          onHire={onHire}
          isHiring={hiringOfferId === offer.id}
          blockedReason={blockedReason}
        />
      ))}
    </div>
  );
}
