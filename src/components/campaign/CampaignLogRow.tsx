import React from 'react';

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';

import { LogSign } from '@/components/ui/Log';
import {
  KindLogRow,
  KindSign,
  type LogKind,
  LogMoney,
} from '@/components/ui/LogKind';
import {
  displayPartNames,
  withUnitNames,
} from '@/lib/campaign/repair/partDisplayName';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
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
  /** Left out where the line has no icon of its own. */
  readonly rowKind?: LogKind;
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
            <React.Fragment key={index}>
              <span className="sr-only">{text}</span>
              {index > 0 && text.endsWith(' ') && ' '}
            </React.Fragment>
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

/** A stored message with units and parts by name and money in whole C-bills. */
export function useReadableMessage(): (message: string) => string {
  const units = useCampaignRosterStore((state) => state.units);
  return (message) =>
    displayPartNames(withWholeCBills(withUnitNames(message, units)));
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
  const message = useReadableMessage()(entry.message);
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
                title={outcome === 'done' ? 'Done' : 'Failed'}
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
