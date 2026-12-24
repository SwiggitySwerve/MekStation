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

import React from 'react';

import type { IMedicalBayItem } from '@/types/campaign/CampaignInventory';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, EmptyState } from '@/components/ui';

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
          <Badge variant={INJURY_VARIANT[item.injuryLevel]}>
            {item.injuryLevel}
          </Badge>
          <Badge variant={STATUS_VARIANT[item.status]}>{item.status}</Badge>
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
}

/**
 * The Medical Bay page body — the injured-pilot list. Renders an empty
 * state when no pilots are injured (design D7 — empty, not error). A
 * recovery-copy note makes clear healing happens on day advancement.
 */
export function MedicalBay({
  medicalBay,
  renderCare,
}: MedicalBayProps): React.ReactElement {
  if (medicalBay.length === 0) {
    return (
      <EmptyState
        title="No Pilots in the Infirmary"
        message="Injured pilots appear here after a battle. Everyone is fit for duty."
        data-testid="bay-empty"
      />
    );
  }

  return (
    <div className="space-y-3" data-testid="medical-bay-list">
      <p
        className="text-text-theme-muted text-xs italic"
        data-testid="medical-bay-recovery-note"
      >
        Wounds heal with rest in about a week each, and sooner with a doctor.
        Advance the day to progress recovery.
      </p>

      {medicalBay.map((item) => (
        <MedicalBayRow
          key={item.pilotId}
          item={item}
          care={renderCare?.(item.pilotId)}
        />
      ))}
    </div>
  );
}
