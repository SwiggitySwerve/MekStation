/**
 * Medical Bay
 *
 * The injured-pilot list (CP2a — `add-campaign-bay-ui`, design D4).
 * Renders `ICampaignInventory.medicalBay` — each injured pilot's injury
 * level, days-to-recover, and recovery status.
 *
 * People get better as days pass (`healingProcessing.ts`). The page adds each
 * patient's care, where the player picks the doctor and orders surgery.
 *
 * @module components/campaign/bays/MedicalBay
 */

import Link from 'next/link';
import React from 'react';

import type { IMedicalBayItem } from '@/types/campaign/CampaignInventory';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Badge, buttonClasses, EmptyState } from '@/components/ui';

const INJURY_VARIANT = {
  none: 'slate',
  light: 'amber',
  serious: 'orange',
  critical: 'red',
  kia: 'red',
} as const;

const STATUS_VARIANT = {
  ready: 'emerald',
  discharged: 'slate',
  recovering: 'blue',
} as const;

interface MedicalBayRowProps {
  /** The medical-bay line item. */
  readonly item: IMedicalBayItem;
  readonly care?: React.ReactNode;
}

/** One injured pilot: the injury, recovery time, status and care. */
function MedicalBayRow({ item, care }: MedicalBayRowProps): React.ReactElement {
  return (
    <CampaignRow
      data-testid={`medical-bay-row-${item.pilotId}`}
      className="sm:items-start"
      title={item.pilotName}
      facts={
        <CampaignFact
          icon="clock"
          word="Recovery"
          data-testid={`medical-bay-recovery-${item.pilotId}`}
        >
          {item.status === 'ready'
            ? 'Cleared for active duty'
            : item.status === 'discharged'
              ? 'Discharged from the roster'
              : `${item.daysToRecover} ${
                  item.daysToRecover === 1 ? 'day' : 'days'
                } to recover`}
        </CampaignFact>
      }
      actions={
        <>
          <Badge
            variant={INJURY_VARIANT[item.injuryLevel]}
            className={item.injuryLevel === 'kia' ? 'uppercase' : 'capitalize'}
          >
            {item.injuryLevel}
          </Badge>
          <Badge variant={STATUS_VARIANT[item.status]} className="capitalize">
            {item.status}
          </Badge>
        </>
      }
    >
      {care}
    </CampaignRow>
  );
}

// =============================================================================
// Medical Bay
// =============================================================================

export interface MedicalBayProps {
  /** The medical-bay line items from the campaign inventory. */
  readonly medicalBay: readonly IMedicalBayItem[];
  /** The care controls of one patient. */
  readonly renderCare?: (pilotId: string) => React.ReactNode;
  /** Campaign id, for the way to the missions from an empty bay. */
  readonly campaignId?: string;
  /** The campaign uses Advanced Medical. */
  readonly advanced?: boolean;
  /** The campaign uses Alternate Medical. */
  readonly alternate?: boolean;
}

/**
 * The Medical Bay page body — the injured-pilot list. Renders an empty
 * state when no pilots are injured (design D7 — empty, not error). A
 * recovery-copy note makes clear healing happens on day advancement.
 */
export function MedicalBay({
  medicalBay,
  renderCare,
  campaignId,
  advanced,
  alternate,
}: MedicalBayProps): React.ReactElement {
  if (medicalBay.length === 0) {
    return (
      <EmptyState
        title="No Pilots in the Infirmary"
        message="Injured pilots appear here after a battle. Everyone is fit for duty."
        action={
          campaignId && (
            <Link
              prefetch={false}
              href={`/gameplay/campaigns/${campaignId}/missions`}
              className={buttonClasses('secondary')}
            >
              Go to Missions
            </Link>
          )
        }
        data-testid="bay-empty"
      />
    );
  }

  let healing =
    'Wounds heal with rest in about a week each, and sooner with a doctor.';
  if (advanced)
    healing =
      'Injuries heal side by side, a day at a time. A doctor treats each once, which can shorten or lengthen it. Without a doctor it may stall.';
  if (alternate)
    healing =
      'A doctor rolls for each injury every day; without one the patient rolls on Mondays. The last roll can leave it permanent.';

  return (
    <CampaignPanel
      title="Patients"
      data-testid="medical-bay-list"
      note={
        <>
          <p data-testid="medical-bay-recovery-note">
            {healing}
            <HostOnly> Advance the day to progress recovery.</HostOnly>
          </p>
          <HostOnly to="choose doctors and order surgery" />
        </>
      }
    >
      <ul className="space-y-2">
        {medicalBay.map((item) => (
          <MedicalBayRow
            key={item.pilotId}
            item={item}
            care={renderCare?.(item.pilotId)}
          />
        ))}
      </ul>
    </CampaignPanel>
  );
}
