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
import { LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { type ICombatOutcome } from '@/types/combat/CombatOutcome';

export interface ContractPanelProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** The contract's status once applied; null when no contract is read. */
  readonly contractStatus?: MissionStatus | null;
  /** Resolved contract display name; null when not yet loaded. */
  readonly contractName?: string | null;
  /** Names of the employer's units this battle cost the contract. */
  readonly alliesLost?: readonly string[];
}

const STATUS_BADGES: Record<
  MissionStatus,
  { variant: 'emerald' | 'amber' | 'red' | 'slate'; label: React.ReactNode }
> = {
  [MissionStatus.ACTIVE]: {
    variant: 'slate',
    label: <LogSign icon="clock" word="In Progress" title="In Progress" />,
  },
  [MissionStatus.PENDING]: {
    variant: 'slate',
    label: <LogSign icon="circle" word="Pending" title="Pending" />,
  },
  [MissionStatus.SUCCESS]: {
    variant: 'emerald',
    label: <KindSign kind="passed" word="Completed" />,
  },
  [MissionStatus.PARTIAL]: { variant: 'amber', label: 'Partial Success' },
  [MissionStatus.FAILED]: {
    variant: 'red',
    label: <KindSign kind="failed" />,
  },
  [MissionStatus.BREACH]: {
    variant: 'red',
    label: <KindSign kind="warning" word="Breach" />,
  },
};

export function ContractPanel({
  outcome,
  contractStatus = null,
  contractName = null,
  alliesLost = [],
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
          {alliesLost.length > 0 && (
            <div
              className="flex items-center justify-between gap-3"
              data-testid="contract-allies-lost"
            >
              <span className="text-text-theme-secondary">
                Employer’s Units Lost
              </span>
              <span className="text-text-theme-primary min-w-0 text-right">
                {alliesLost.join(', ')}
                <span className="text-text-theme-secondary block text-xs">
                  Contract score −{alliesLost.length}
                </span>
              </span>
            </div>
          )}
        </div>
      </CardSection>
    </Card>
  );
}
