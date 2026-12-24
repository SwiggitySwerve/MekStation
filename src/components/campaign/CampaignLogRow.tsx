import React from 'react';

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';

import { LogSign } from '@/components/ui/Log';
import {
  KindLogRow,
  KindSign,
  type LogKind,
  LogMoney,
} from '@/components/ui/LogKind';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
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
  // The icon says "Contract", so what is left starts the sentence. After any
  // other word stands a name, which keeps its own letters.
  const start =
    rowKind === 'contract'
      ? parts.findIndex(({ kind }) => kind !== rowKind)
      : -1;
  return (
    <>
      {parts.map(({ text, kind }, index) => {
        if (!kind)
          return (
            <LogMoney
              key={index}
              text={
                index === start
                  ? text.charAt(0).toUpperCase() + text.slice(1)
                  : text
              }
            />
          );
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

/** One entry of the campaign log, wherever it is listed. */
export function CampaignLogRow({
  entry,
  ...rest
}: {
  readonly entry: Pick<ICampaignActivityDisplayRow, 'category' | 'message'>;
} & Omit<
  React.ComponentProps<typeof KindLogRow>,
  'kind' | 'word' | 'text' | 'title'
>): React.ReactElement {
  const message = displayPartNames(withWholeCBills(entry.message));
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
      title={message}
      {...rest}
    />
  );
}
