/**
 * Past missions may predate the private battle archive. Offer replay only
 * for a receipt on this campaign and match. Salvage values are inventory
 * estimates, separate from the payment credited to the ledger. Saved codes
 * from older reports that this view does not know stay readable as raw text.
 * The saved turn is the report's turn number, so it reads as the turn the
 * battle ended on, matching the battle review, not as a count of turns.
 */
import type { ReactElement } from 'react';

import type {
  ISalvageCandidate,
  ISalvageReport,
  SalvageDisposition,
} from '@/types/campaign/Salvage';
import type { SerializedTransaction } from '@/types/campaign/SerializedCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { AppIcon } from '@/components/ui/AppIcon';
import { disabledButtonClasses } from '@/components/ui/Button';
import { LogSign } from '@/components/ui/Log';
import { KindLogRow, KindSign, type LogKind } from '@/components/ui/LogKind';
import { TRANSACTION_TYPE_SIGN } from '@/lib/campaign/fastForward/invariants/ledger';
import { DamageLevel } from '@/types/campaign/Salvage';
import { formatCostFull } from '@/utils/formatting/gameValueFormatters';

import { OUTCOME_LABEL } from '../soloReview/soloReviewModel';
import { panelClass } from './deployment/SoloDeploymentSections';
import { plural } from './roster/soloRosterModel';

interface IHistoryProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onOpen: (matchId: string) => void;
}

const FINAL_STATUS_LABEL: Readonly<
  Record<ISalvageCandidate['finalStatus'], string>
> = {
  intact: 'Intact',
  damaged: 'Damaged',
  crippled: 'Crippled',
  destroyed: 'Destroyed',
  ejected: 'Ejected',
};

const DISPOSITION_LABEL: Readonly<Record<SalvageDisposition, string>> = {
  mercenary: 'Company share',
  employer: 'Employer share',
  'auction-mercenary': 'Company share (auction)',
  'auction-employer': 'Employer share (auction)',
};

/** Money in or out; an entry of an unknown type only says it is money. */
function moneyKind({ type, amount }: SerializedTransaction): LogKind {
  const signs: Readonly<Record<string, number>> = TRANSACTION_TYPE_SIGN;
  if (!Object.hasOwn(signs, type)) return 'finances';
  return signs[type] * amount < 0 ? 'moneyOut' : 'moneyIn';
}

/** Known codes get a label; an unknown saved code shows as saved. */
function savedLabel(
  table: Readonly<Record<string, string>>,
  code: string | undefined,
): string | undefined {
  if (!code) return undefined;
  return Object.hasOwn(table, code) ? table[code] : code;
}

function salvageFacts(item: ISalvageCandidate): string {
  const destroyedWreck =
    item.damageLevel === DamageLevel.Destroyed && item.recoveredValue === 0;
  return [
    item.designation,
    item.partId,
    savedLabel(FINAL_STATUS_LABEL, item.finalStatus),
    savedLabel(DISPOSITION_LABEL, item.disposition),
    destroyedWreck
      ? 'No recoverable value: destroyed beyond salvage'
      : undefined,
  ]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
}

function SalvageDetails({ report }: { report: ISalvageReport }): ReactElement {
  return (
    <details className="text-text-theme-secondary pl-7 text-[13px]">
      <summary className="text-accent min-h-6 cursor-pointer py-1 font-medium pointer-coarse:min-h-11 pointer-coarse:py-3">
        Salvage · {plural(report.candidates.length, 'item')}
      </summary>
      <p>
        Company share {formatCostFull(report.totalValueMercenary)} · Employer
        share {formatCostFull(report.totalValueEmployer)}
      </p>
      <ul>
        {report.candidates.map((item, index) => (
          <li key={item.unitId + '-' + index}>
            <KindLogRow
              kind="salvage"
              text={salvageFacts(item)}
              result={formatCostFull(item.recoveredValue)}
            />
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
          <ol className="max-h-80 overflow-auto">
            {[...desk.transactions].reverse().map((row) => (
              <li key={row.id}>
                <KindLogRow
                  kind={moneyKind(row)}
                  text={
                    <>
                      <span className="text-text-theme-secondary tabular-nums">
                        {row.date.slice(0, 10)}
                      </span>{' '}
                      {row.description}
                    </>
                  }
                  result={formatCostFull(row.amount)}
                />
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
              <li key={mission.id} className="py-1">
                <KindLogRow
                  kind={
                    mission.result === 'pending' ? 'battle' : mission.result
                  }
                  word={
                    mission.result === 'pending'
                      ? 'Pending'
                      : OUTCOME_LABEL[mission.result]
                  }
                  text={
                    <h3 className="inline font-semibold">{mission.name}</h3>
                  }
                  detail={
                    <span className="text-text-theme-secondary inline-flex flex-wrap gap-x-3 pl-2">
                      {mission.turnsPlayed !== undefined && (
                        <span title="Ended on Turn">
                          <LogSign icon="clock" word="Ended on turn" />{' '}
                          {mission.turnsPlayed}
                        </span>
                      )}
                      {receipt ? (
                        <>
                          <span>
                            <KindSign kind="moneyIn" word="Payment" />{' '}
                            {formatCostFull(receipt.payment)}
                          </span>
                          <span>
                            <KindSign kind="salvage" word="Salvage value" />{' '}
                            {formatCostFull(receipt.salvageValue)}
                          </span>
                        </>
                      ) : (
                        <span>No local battle recording for this mission.</span>
                      )}
                    </span>
                  }
                  result={
                    receipt && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={'Replay ' + mission.name}
                        title="Replay Battle"
                        onClick={() => onOpen(receipt.matchId)}
                        className={`text-accent hover:bg-surface-raised focus-visible:ring-accent flex min-h-6! min-w-8 items-center justify-center rounded p-0! focus-visible:ring-2 pointer-coarse:min-h-11! pointer-coarse:min-w-11 ${disabledButtonClasses}`}
                      >
                        <AppIcon name="replay" />
                      </button>
                    )
                  }
                />
                {receipt && salvage && <SalvageDetails report={salvage} />}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
