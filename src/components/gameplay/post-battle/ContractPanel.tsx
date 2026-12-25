/**
 * ContractPanel
 *
 * Renders the status applying the outcome leaves the contract at, which the
 * caller works out with the apply step's own `applyContractDelta`.
 * Hidden entirely when the outcome carries no `contractId` (standalone
 * skirmish).
 *
 * Pure presentational. Caller passes the resolved contract metadata —
 * the panel doesn't reach into stores.
 *
 * @module components/gameplay/post-battle/ContractPanel
 */

import React from 'react';

import { Badge } from '@/components/ui/Badge';
import { Card, CardSection } from '@/components/ui/Card';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { wholeCBills } from '@/types/campaign/Money';
import { type ICombatOutcome } from '@/types/combat/CombatOutcome';

export interface ContractPanelProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** The contract's status once applied; null when no contract is read. */
  readonly contractStatus?: MissionStatus | null;
  /** Resolved contract display name; null when not yet loaded. */
  readonly contractName?: string | null;
  /** Resolved employer display name; null when unknown. */
  readonly employerName?: string | null;
  /** Optional payment delta (positive = bonus, negative = penalty) in C-Bills. */
  readonly paymentDelta?: number | null;
}

const STATUS_BADGES: Record<
  MissionStatus,
  { variant: 'emerald' | 'amber' | 'red' | 'slate'; label: string }
> = {
  [MissionStatus.ACTIVE]: { variant: 'slate', label: 'In Progress' },
  [MissionStatus.PENDING]: { variant: 'slate', label: 'Pending' },
  [MissionStatus.SUCCESS]: { variant: 'emerald', label: 'Completed' },
  [MissionStatus.PARTIAL]: { variant: 'amber', label: 'Partial Success' },
  [MissionStatus.FAILED]: { variant: 'red', label: 'Failed' },
  [MissionStatus.BREACH]: { variant: 'red', label: 'Breach' },
};

function formatPaymentDelta(delta: number): string {
  const sign = delta >= 0 ? '+' : '−';
  return `${sign}${wholeCBills(Math.abs(delta))} CB`;
}

export function ContractPanel({
  outcome,
  contractStatus = null,
  contractName = null,
  employerName = null,
  paymentDelta = null,
}: ContractPanelProps): React.ReactElement | null {
  // Hide entirely when the outcome doesn't link to a contract — keeps
  // the layout from showing a placeholder for standalone skirmishes.
  if (!outcome.contractId) {
    return null;
  }

  const badge = contractStatus && STATUS_BADGES[contractStatus];

  return (
    <Card data-testid="contract-panel">
      <CardSection title="Contract" titleColor="violet">
        <div className="space-y-2 text-sm">
          {contractName ? (
            <div className="flex items-center justify-between">
              <span className="text-text-theme-secondary">Name</span>
              <span
                className="text-text-theme-primary font-medium"
                data-testid="contract-name"
              >
                {contractName}
              </span>
            </div>
          ) : null}
          {employerName ? (
            <div className="flex items-center justify-between">
              <span className="text-text-theme-secondary">Employer</span>
              <span
                className="text-text-theme-primary"
                data-testid="contract-employer"
              >
                {employerName}
              </span>
            </div>
          ) : null}
          {badge && (
            <div className="flex items-center justify-between">
              <span className="text-text-theme-secondary">Status</span>
              <Badge
                variant={badge.variant}
                size="sm"
                data-testid="contract-status"
              >
                {badge.label}
              </Badge>
            </div>
          )}
          {paymentDelta !== null && paymentDelta !== 0 ? (
            <div className="flex items-center justify-between">
              <span className="text-text-theme-secondary">Payment Change</span>
              <span
                className={
                  paymentDelta >= 0 ? 'text-emerald-400' : 'text-red-400'
                }
                data-testid="contract-payment-delta"
              >
                {formatPaymentDelta(paymentDelta)}
              </span>
            </div>
          ) : null}
        </div>
      </CardSection>
    </Card>
  );
}
