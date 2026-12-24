import React from 'react';

import type { ICampaignActivityDisplayRow } from '@/lib/campaign/activity/campaignActivityDisplay';

import { LogSign } from '@/components/ui/Log';
import { KindLogRow } from '@/components/ui/LogKind';
import { withWholeCBills } from '@/types/campaign/Money';

import { campaignLogLine } from './campaignLogLine';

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
  const { kind, before, said, after, outcome } = campaignLogLine(
    entry.category,
    message,
  );
  return (
    <KindLogRow
      kind={kind}
      word={said ? '' : undefined}
      text={
        <>
          {before}
          {said && <span className="sr-only">{said}</span>}
          {after}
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
