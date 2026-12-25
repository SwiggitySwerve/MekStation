/**
 * Salvage Acceptance Panel
 *
 * The salvage-candidate list with per-item accept / decline actions and a
 * running mercenary-share value total (CP2a — `add-campaign-bay-ui`,
 * design D5).
 *
 * Accepting / declining flips the item's `status` (`pending → accepted |
 * declined`) on the campaign's `salvageAllocations` state. The running
 * value total is a PURE projection over item `status` — it is the sum of
 * `recoveredValue` across `accepted` items, so declining an item drops it
 * from the total with no incremental accumulator that could double-count.
 *
 * @module components/campaign/bays/SalvageAcceptancePanel
 */

import Link from 'next/link';
import React from 'react';

import type { ISalvageBayItem } from '@/types/campaign/CampaignInventory';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import {
  Badge,
  Button,
  buttonClasses,
  Card,
  EmptyState,
} from '@/components/ui';
import { computeAcceptedSalvageValue } from '@/lib/campaign/bays/campaignBaySelectors';
import { type SalvageDecision } from '@/stores/campaign/campaignBayActions';
import { formatCBills } from '@/types/campaign/Money';

// =============================================================================
// Formatting
// =============================================================================

const STATUS_VARIANT = {
  accepted: 'emerald',
  declined: 'red',
  pending: 'amber',
} as const;

// =============================================================================
// Salvage Row
// =============================================================================

interface SalvageRowProps {
  /** The salvage-bay line item. */
  readonly item: ISalvageBayItem;
  /** Record an accept/decline decision for this item. */
  readonly onDecide: (partId: string, decision: SalvageDecision) => void;
}

/**
 * One Salvage Acceptance row. Shows the recovered value and disposition,
 * and exposes accept / decline actions.
 */
function SalvageRow({ item, onDecide }: SalvageRowProps): React.ReactElement {
  return (
    <CampaignRow
      data-testid={`salvage-row-${item.partId}`}
      title={item.designation}
      facts={
        <>
          <CampaignFact
            icon="c-bills"
            word="Value"
            data-testid={`salvage-value-${item.partId}`}
          >
            {formatCBills(item.recoveredValue)}
          </CampaignFact>
          <span className="capitalize">{item.disposition} share</span>
        </>
      }
      actions={
        <>
          <span id={`salvage-status-${item.partId}`}>
            <Badge variant={STATUS_VARIANT[item.status]} className="capitalize">
              {item.status}
            </Badge>
          </span>
          <HostOnly>
            <Button
              onClick={() => onDecide(item.partId, 'accepted')}
              disabled={item.status === 'accepted'}
              aria-describedby={
                item.status === 'accepted'
                  ? `salvage-status-${item.partId}`
                  : undefined
              }
              data-testid={`salvage-accept-${item.partId}`}
            >
              Accept
            </Button>
            <Button
              variant="danger"
              onClick={() => onDecide(item.partId, 'declined')}
              disabled={
                item.status === 'declined' || item.status === 'accepted'
              }
              aria-describedby={
                item.status === 'pending'
                  ? undefined
                  : `salvage-status-${item.partId}`
              }
              data-testid={`salvage-decline-${item.partId}`}
            >
              Decline
            </Button>
          </HostOnly>
        </>
      }
    />
  );
}

// =============================================================================
// Salvage Acceptance Panel
// =============================================================================

export interface SalvageAcceptancePanelProps {
  /** The salvage-bay line items from the campaign inventory. */
  readonly salvageBay: readonly ISalvageBayItem[];
  /**
   * Record an accept/decline decision. The page wires this to
   * `setSalvageItemStatus`.
   */
  readonly onDecide: (partId: string, decision: SalvageDecision) => void;
  /** Campaign id, for the way to the missions from an empty list. */
  readonly campaignId?: string;
}

/**
 * The Salvage Acceptance panel body — the salvage-candidate list with
 * accept/decline actions and a running mercenary-share value total.
 * Renders an empty state when there are no candidates (design D7 —
 * empty, not error).
 */
export function SalvageAcceptancePanel({
  salvageBay,
  onDecide,
  campaignId,
}: SalvageAcceptancePanelProps): React.ReactElement {
  if (salvageBay.length === 0) {
    return (
      <EmptyState
        title="No Salvage to Review"
        message="Salvage candidates appear here after a contract battle is resolved."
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

  // The running total is a pure projection over item status — only
  // `accepted` items contribute (design D5).
  const acceptedTotal = computeAcceptedSalvageValue(salvageBay);
  const acceptedCount = salvageBay.filter(
    (item) => item.status === 'accepted',
  ).length;

  return (
    <div className="space-y-4" data-testid="salvage-panel">
      {/* Running mercenary-share value total. */}
      <Card className="p-4" data-testid="salvage-value-total">
        <div className="flex items-center justify-between">
          <span className="text-text-theme-secondary text-sm">
            Accepted salvage value ({acceptedCount} of {salvageBay.length})
          </span>
          <span className="text-accent font-mono text-lg font-semibold">
            {formatCBills(acceptedTotal)}
          </span>
        </div>
      </Card>

      <HostOnly to="accept or decline salvage" />
      <ul className="space-y-2">
        {salvageBay.map((item) => (
          <SalvageRow key={item.partId} item={item} onDecide={onDecide} />
        ))}
      </ul>
    </div>
  );
}
