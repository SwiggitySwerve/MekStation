/**
 * Past missions may predate the private battle archive. Offer replay only
 * for a receipt on this campaign and match. Salvage values are inventory
 * estimates, separate from the payment credited to the ledger.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type { ReactElement } from 'react';

import type { ISalvageReport } from '@/types/campaign/Salvage';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { Button } from '@/components/ui';
import { formatCostFull } from '@/utils/formatting/gameValueFormatters';

import { OUTCOME_LABEL } from '../soloReview/soloReviewModel';
import { panelClass } from './deployment/SoloDeploymentSections';

interface IHistoryProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onOpen: (matchId: string) => void;
}

function SalvageDetails({ report }: { report: ISalvageReport }): ReactElement {
  return (
    <details>
      <summary className="text-accent min-h-11 cursor-pointer py-3 font-medium">
        Salvage · {report.candidates.length} items
      </summary>
      <p>
        Company share {formatCostFull(report.totalValueMercenary)} · Employer
        share {formatCostFull(report.totalValueEmployer)}
      </p>
      <ul className="my-2 space-y-1">
        {report.candidates.map((item, index) => (
          <li key={item.unitId + '-' + index}>
            {item.designation}
            {item.partId ? ' · ' + item.partId : ''} · {item.finalStatus} ·{' '}
            {item.disposition} · {formatCostFull(item.recoveredValue)}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function SoloCampaignHistory({
  desk,
  busy,
  onOpen,
}: IHistoryProps): ReactElement {
  const receipts = new Map(
    desk.receipts
      .filter((row) => row.campaignId === desk.campaignId)
      .map((row) => [row.matchId, row]),
  );
  const finished = desk.missions
    .filter((m) => m.result !== 'pending')
    .reverse();
  return (
    <div className="space-y-4">
      <section className={panelClass} aria-label="Company finances">
        <h2 className="text-text-theme-primary font-semibold">
          Company finances
        </h2>
        <p
          className="text-text-theme-primary my-3 text-xl font-semibold tabular-nums"
          data-testid="campaign-balance"
        >
          {formatCostFull(desk.balance)}
        </p>
        <details>
          <summary className="text-accent min-h-11 cursor-pointer py-3 text-sm font-medium">
            Transactions ({desk.transactions.length})
          </summary>
          <ol className="text-text-theme-secondary max-h-80 space-y-3 overflow-auto text-sm">
            {[...desk.transactions].reverse().map((row) => (
              <li key={row.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {row.date.slice(0, 10)} · {row.description}
                </span>
                <span className="tabular-nums">
                  {formatCostFull(row.amount)}
                </span>
              </li>
            ))}
          </ol>
        </details>
      </section>
      <section className={panelClass} aria-label="Mission history">
        <h2 className="text-text-theme-primary font-semibold">
          Mission history
        </h2>
        {!finished.length && (
          <p className="text-text-theme-secondary mt-3 text-sm">
            No completed missions yet.
          </p>
        )}
        <ol className="divide-border-theme divide-y">
          {finished.map((mission) => {
            const matchId = mission.gameSessionId;
            const receipt = matchId ? receipts.get(matchId) : undefined;
            const salvage = matchId ? desk.salvage[matchId] : undefined;
            return (
              <li
                key={mission.id}
                className="text-text-theme-secondary space-y-1 py-3 text-sm"
              >
                <h3 className="text-text-theme-primary font-medium">
                  {mission.name}
                </h3>
                <p>
                  {mission.result === 'pending'
                    ? 'Pending'
                    : OUTCOME_LABEL[mission.result]}
                  {mission.turnsPlayed !== undefined
                    ? ' · ' + mission.turnsPlayed + ' turns'
                    : ''}
                </p>
                {receipt ? (
                  <>
                    <p>
                      Payment {formatCostFull(receipt.payment)} · Salvage value{' '}
                      {formatCostFull(receipt.salvageValue)}
                    </p>
                    {salvage && <SalvageDetails report={salvage} />}
                    <Button
                      variant="secondary"
                      disabled={busy}
                      aria-label={'Replay ' + mission.name}
                      onClick={() => onOpen(receipt.matchId)}
                    >
                      Replay battle
                    </Button>
                  </>
                ) : (
                  <p>No local battle recording for this mission.</p>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
