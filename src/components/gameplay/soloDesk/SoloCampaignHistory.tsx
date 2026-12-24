/**
 * Past missions may predate the private battle archive. Offer replay only
 * for a receipt on this campaign and match. Salvage values are inventory
 * estimates, separate from the payment credited to the ledger. Saved codes
 * from older reports that this view does not know stay readable as raw text.
 * The saved turn is the report's turn number, so it reads as the turn the
 * battle ended on, matching the battle review, not as a count of turns.
 */
import { Fragment, type ReactElement } from 'react';

import type {
  ISalvageCandidate,
  ISalvageReport,
  SalvageDisposition,
} from '@/types/campaign/Salvage';
import type { SerializedTransaction } from '@/types/campaign/SerializedCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { campaignLogLine } from '@/components/campaign/campaignLogLine';
import { CampaignLogWords } from '@/components/campaign/CampaignLogRow';
import { AppIcon } from '@/components/ui/AppIcon';
import { disabledButtonClasses } from '@/components/ui/Button';
import { LogSign } from '@/components/ui/Log';
import {
  KindLogRow,
  KindSign,
  type LogKind,
  LogMoney,
} from '@/components/ui/LogKind';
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

type SavedSign = readonly [kind: LogKind | undefined, label: string];

const FINAL_STATUS: Readonly<
  Record<ISalvageCandidate['finalStatus'], SavedSign>
> = {
  intact: [undefined, 'Intact'],
  damaged: ['damaged', 'Damaged'],
  crippled: [undefined, 'Crippled'],
  destroyed: ['destroyed', 'Destroyed'],
  ejected: [undefined, 'Ejected'],
};

const DISPOSITION: Readonly<Record<SalvageDisposition, SavedSign>> = {
  mercenary: ['company', 'Company share'],
  employer: ['employer', 'Employer share'],
  'auction-mercenary': ['company', 'Company share (auction)'],
  'auction-employer': ['employer', 'Employer share (auction)'],
};

/** Money in or out; an entry of an unknown type only says it is money. */
function moneyKind({ type, amount }: SerializedTransaction): LogKind {
  const signs: Readonly<Record<string, number>> = TRANSACTION_TYPE_SIGN;
  if (!Object.hasOwn(signs, type)) return 'finances';
  return signs[type] * amount < 0 ? 'moneyOut' : 'moneyIn';
}

/** A known code shows its icon or its label; an unknown one shows as saved. */
function SavedCode({
  table,
  code,
}: {
  readonly table: Readonly<Record<string, SavedSign>>;
  readonly code: string;
}): ReactElement {
  if (!Object.hasOwn(table, code)) return <>{code}</>;
  const [kind, label] = table[code];
  return kind ? <KindSign kind={kind} word={label} /> : <>{label}</>;
}

function SalvageFacts({ item }: { item: ISalvageCandidate }): ReactElement {
  const facts = [
    item.designation,
    item.partId,
    item.finalStatus && (
      <SavedCode table={FINAL_STATUS} code={item.finalStatus} />
    ),
    item.disposition && (
      <SavedCode table={DISPOSITION} code={item.disposition} />
    ),
    item.damageLevel === DamageLevel.Destroyed &&
      item.recoveredValue === 0 &&
      'No recoverable value: destroyed beyond salvage',
  ].filter(Boolean);
  return (
    <>
      {facts.map((fact, index) => (
        <Fragment key={index}>
          {index > 0 && ' · '}
          {fact}
        </Fragment>
      ))}
    </>
  );
}

function SalvageDetails({ report }: { report: ISalvageReport }): ReactElement {
  return (
    <details className="text-text-theme-secondary pl-7 text-[13px]">
      <summary className="text-accent min-h-6 cursor-pointer py-1 font-medium pointer-coarse:min-h-11 pointer-coarse:py-3">
        Salvage · {plural(report.candidates.length, 'item')}
      </summary>
      <p>
        <KindSign kind="company" />{' '}
        <LogMoney text={formatCostFull(report.totalValueMercenary)} /> ·{' '}
        <KindSign kind="employer" />{' '}
        <LogMoney text={formatCostFull(report.totalValueEmployer)} />
      </p>
      <ul>
        {report.candidates.map((item, index) => (
          <li key={item.unitId + '-' + index}>
            <KindLogRow
              kind="salvage"
              text={<SalvageFacts item={item} />}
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
                      <CampaignLogWords
                        parts={
                          campaignLogLine('finances', row.description).parts
                        }
                        rowKind={moneyKind(row)}
                      />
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
                            <LogMoney text={formatCostFull(receipt.payment)} />
                          </span>
                          <span>
                            <KindSign kind="salvage" word="Salvage value" />{' '}
                            <LogMoney
                              text={formatCostFull(receipt.salvageValue)}
                            />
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
