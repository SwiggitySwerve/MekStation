import React from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';
import type { ReputationPart } from '@/lib/campaign/reputation/companyReputation';

import { useCompanyReputation } from '@/lib/campaign/hooks/useCompanyReputation';
import { plural } from '@/utils/formatting/plural';

import { CampaignFactList } from '../CampaignFactList';
import { CampaignPanel } from '../CampaignPanel';
import { gainTone } from '../gainTone';
import { CampaignDashboardFigure } from './CampaignDashboardFigure';

const PARTS: readonly {
  readonly part: ReputationPart;
  readonly icon: AppIconName;
  readonly label: string;
}[] = [
  { part: 'start', icon: 'players', label: 'Every Company Starts With' },
  { part: 'successes', icon: 'trophy', label: 'Contracts Won' },
  { part: 'breaches', icon: 'contract', label: 'Contracts Breached' },
  { part: 'defaults', icon: 'loan', label: 'Collateral Refused' },
  { part: 'executions', icon: 'prisoner', label: 'Prisoners Executed' },
  { part: 'loans', icon: 'loan', label: 'Loans' },
  { part: 'commander', icon: 'star', label: "Commander's Abilities" },
];

/** "+1", "-2.5" or "0", to one place. */
function signed(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

/** The company's reputation and what it is made of. */
export function ReputationCard(): React.ReactElement | null {
  const reputation = useCompanyReputation();
  if (!reputation) return null;
  const { score, parts, unreadable, counts, freeRaises } = reputation;
  const happened: Partial<Record<ReputationPart, number>> = {
    successes: reputation.successes,
    breaches: reputation.breaches,
    defaults: reputation.defaults,
    executions: reputation.executions,
  };
  const made = PARTS.filter(
    ({ part }) => parts[part] !== 0 || (happened[part] ?? 0) > 0,
  );
  return (
    <CampaignPanel
      level={3}
      title="Reputation"
      data-testid="dashboard-card-reputation"
    >
      <CampaignDashboardFigure
        label="Current Score"
        data-testid="reputation-score"
      >
        {score}
      </CampaignDashboardFigure>
      {made.length > 0 && (
        <CampaignFactList
          className="mt-3 *:text-sm"
          facts={made.map(({ part, icon, label }) => ({
            icon,
            label: happened[part] ? `${label} (${happened[part]})` : label,
            value: (
              <span
                className={`tabular-nums ${gainTone(parts[part])}`}
                data-testid={`reputation-${part}`}
              >
                {signed(parts[part])}
              </span>
            ),
          }))}
        />
      )}
      <div className="text-text-theme-secondary mt-3 space-y-1 text-sm">
        {counts && (
          <p>
            {freeRaises > 0
              ? `Pays for ${plural(freeRaises, 'raise')} on every contract you negotiate.`
              : 'Above 0 it pays for raises when you negotiate a contract.'}
          </p>
        )}
        {Object.values(happened).some((count) => count > 0) && (
          <p>
            New people change it: each counts only what happened since they
            joined.
          </p>
        )}
        {unreadable > 0 && (
          <p data-testid="reputation-unreadable">
            {plural(unreadable, 'old contract')} without a clear result or date{' '}
            {unreadable === 1 ? 'counts' : 'count'} for nothing.
          </p>
        )}
      </div>
    </CampaignPanel>
  );
}
