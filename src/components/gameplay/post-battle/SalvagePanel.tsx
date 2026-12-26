/**
 * SalvagePanel
 *
 * Renders the Wave 3a `ISalvageReport` as a two-column UI: per-side
 * totals on top, candidate list below. When `report` is null/empty
 * says that there is nothing to list.
 *
 * Pure presentational — caller is responsible for fetching the
 * `ISalvageReport` from the salvage engine before render.
 *
 * @module components/gameplay/post-battle/SalvagePanel
 */

import React from 'react';

import { Badge } from '@/components/ui/Badge';
import { Card, CardSection } from '@/components/ui/Card';
import { KindSign, LogMoney } from '@/components/ui/LogKind';
import { formatCBills } from '@/types/campaign/Money';
import {
  DamageLevel,
  type ISalvageCandidate,
  type ISalvageReport,
} from '@/types/campaign/Salvage';

export interface SalvagePanelProps {
  /** The salvage report, recorded or previewed; null when there is none. */
  readonly report: ISalvageReport | null;
}

/** A whole C-bill amount, with the C-bills sign beside it. */
function Amount({ value }: { readonly value: number }): React.ReactElement {
  return <LogMoney text={formatCBills(value)} />;
}

function dispositionBadgeVariant(
  disposition: ISalvageCandidate['disposition'],
): 'emerald' | 'amber' | 'cyan' | 'slate' {
  if (disposition === 'mercenary') return 'emerald';
  if (disposition === 'employer') return 'cyan';
  if (disposition === 'auction-mercenary') return 'amber';
  return 'slate';
}

const COMPANY = <KindSign kind="company" word="Your Company" />;
const EMPLOYER = <KindSign kind="employer" word="Employer" />;
const AUCTION = <KindSign kind="auction" word="(Auction)" />;

const DISPOSITION_LABEL: Readonly<
  Record<ISalvageCandidate['disposition'], React.ReactNode>
> = {
  mercenary: COMPANY,
  employer: EMPLOYER,
  'auction-mercenary': (
    <>
      {COMPANY} {AUCTION}
    </>
  ),
  'auction-employer': (
    <>
      {EMPLOYER} {AUCTION}
    </>
  ),
};

/** How far a unit is damaged; the middle steps keep the word for how far. */
const DAMAGE_LABEL: Readonly<Record<DamageLevel, React.ReactNode>> = {
  [DamageLevel.Intact]: <KindSign kind="intact" />,
  [DamageLevel.Light]: (
    <>
      Light <KindSign kind="damaged" word="Damage" />
    </>
  ),
  [DamageLevel.Moderate]: (
    <>
      Moderate <KindSign kind="damaged" word="Damage" />
    </>
  ),
  [DamageLevel.Heavy]: (
    <>
      Heavy <KindSign kind="damaged" word="Damage" />
    </>
  ),
  [DamageLevel.Destroyed]: <KindSign kind="destroyed" />,
};

function CandidateRow({
  candidate,
}: {
  readonly candidate: ISalvageCandidate;
}): React.ReactElement {
  return (
    <li
      className="border-border-theme-subtle flex items-center justify-between border-b py-2 last:border-b-0"
      data-testid={`salvage-candidate-${candidate.unitId}`}
    >
      <div>
        <div className="text-text-theme-primary text-sm font-medium">
          {candidate.designation}
        </div>
        <div className="text-text-theme-secondary mt-0.5 text-xs">
          {DAMAGE_LABEL[candidate.damageLevel]} &middot;{' '}
          {Math.round(candidate.recoveryPercentage * 100)}%{' '}
          <KindSign kind="salvage" word="recovery" />
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="text-text-theme-primary text-sm whitespace-nowrap tabular-nums">
          <Amount value={candidate.recoveredValue} />
        </div>
        <Badge
          variant={dispositionBadgeVariant(candidate.disposition)}
          size="sm"
          className="gap-1"
        >
          {DISPOSITION_LABEL[candidate.disposition]}
        </Badge>
      </div>
    </li>
  );
}

export function SalvagePanel({
  report,
}: SalvagePanelProps): React.ReactElement {
  // Empty state: no report at all OR a report with zero candidates.
  if (!report || report.candidates.length === 0) {
    return (
      <Card data-testid="salvage-panel">
        <CardSection title="Salvage" titleColor="amber">
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="salvage-empty"
          >
            {report
              ? 'No salvage recovered from this battle.'
              : 'No salvage figures are available for this battle.'}
          </p>
        </CardSection>
      </Card>
    );
  }

  // Partition candidates by recipient. We bucket auction variants into
  // their downstream side so the totals match the engine's split.
  const mercenaryCandidates = report.candidates.filter(
    (c) =>
      c.disposition === 'mercenary' || c.disposition === 'auction-mercenary',
  );
  const employerCandidates = report.candidates.filter(
    (c) => c.disposition === 'employer' || c.disposition === 'auction-employer',
  );

  return (
    <Card data-testid="salvage-panel">
      <CardSection title="Salvage" titleColor="amber">
        <div
          className="mb-4 grid grid-cols-2 gap-4 text-sm"
          data-testid="salvage-totals"
        >
          <div className="bg-surface-raised/30 rounded-md p-3">
            <div className="text-text-theme-secondary text-xs">
              Your Company
            </div>
            <div
              className="mt-1 whitespace-nowrap text-emerald-400 tabular-nums"
              data-testid="salvage-total-mercenary"
            >
              <Amount value={report.totalValueMercenary} />
            </div>
          </div>
          <div className="bg-surface-raised/30 rounded-md p-3">
            <div className="text-text-theme-secondary text-xs">Employer</div>
            <div
              className="mt-1 whitespace-nowrap text-cyan-400 tabular-nums"
              data-testid="salvage-total-employer"
            >
              <Amount value={report.totalValueEmployer} />
            </div>
          </div>
        </div>

        {report.exchangePaid !== undefined && (
          <p className="text-text-theme-secondary mb-3 text-sm">
            The employer keeps the salvage and pays{' '}
            <Amount value={report.exchangePaid} /> for your share.
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div data-testid="salvage-mercenary-list">
            <div className="text-text-theme-secondary mb-2 text-xs font-semibold">
              Your Share ({mercenaryCandidates.length})
            </div>
            {mercenaryCandidates.length === 0 ? (
              <p className="text-text-theme-muted text-xs">None</p>
            ) : (
              <ul>
                {mercenaryCandidates.map((c) => (
                  <CandidateRow key={c.unitId} candidate={c} />
                ))}
              </ul>
            )}
          </div>
          <div data-testid="salvage-employer-list">
            <div className="text-text-theme-secondary mb-2 text-xs font-semibold">
              Employer Share ({employerCandidates.length})
            </div>
            {employerCandidates.length === 0 ? (
              <p className="text-text-theme-muted text-xs">None</p>
            ) : (
              <ul>
                {employerCandidates.map((c) => (
                  <CandidateRow key={c.unitId} candidate={c} />
                ))}
              </ul>
            )}
          </div>
        </div>
      </CardSection>
    </Card>
  );
}
