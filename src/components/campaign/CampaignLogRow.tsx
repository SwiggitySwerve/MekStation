import React from 'react';

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';

import { LogSign } from '@/components/ui/Log';
import {
  KindLogRow,
  KindSign,
  type LogKind,
  LogMoney,
} from '@/components/ui/LogKind';
import { withWholeCBills } from '@/types/campaign/Money';

import { campaignLogLine, type ICampaignLogPart } from './campaignLogLine';

/**
 * A campaign message with an icon for every standard word. What the icon of
 * its row says already is only read out.
 */
export function CampaignLogWords({
  parts,
  rowKind,
}: {
  readonly parts: readonly ICampaignLogPart[];
  readonly rowKind: LogKind;
}): React.ReactElement {
  return (
    <>
      {parts.map(({ text, kind }, index) => {
        if (!kind) return <LogMoney key={index} text={text} />;
        if (kind === rowKind)
          return (
            <span key={index} className="sr-only">
              {text}
            </span>
          );
        return (
          <React.Fragment key={index}>
            {text.startsWith(' ') && ' '}
            <KindSign kind={kind} word={text.trim()} />
            {text.endsWith(' ') && ' '}
          </React.Fragment>
        );
      })}
    </>
  );
}

/** One entry of the campaign log, on the dashboard and on its own page. */
export function CampaignLogRow({
  entry,
  result,
  ...rest
}: {
  readonly entry: ICampaignActivityDisplayRow;
  readonly result?: React.ReactNode;
  readonly 'data-testid': string;
}): React.ReactElement {
  const message = withWholeCBills(entry.message);
  const { kind, parts, outcome } = campaignLogLine(entry.category, message);
  return (
    <KindLogRow
      kind={kind}
      word={parts.some((part) => part.kind === kind) ? '' : undefined}
      text={
        <>
          <CampaignLogWords parts={parts} rowKind={kind} />
          {outcome && (
            <>
              {' '}
              <LogSign
                icon={outcome === 'done' ? 'check' : 'close'}
                word=""
                className={
                  outcome === 'done' ? 'text-emerald-400' : 'text-red-400'
                }
              />
            </>
          )}
        </>
      }
      result={result}
      title={message}
      {...rest}
    />
  );
}
