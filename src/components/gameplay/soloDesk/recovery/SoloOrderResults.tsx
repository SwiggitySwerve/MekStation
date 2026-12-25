/** One order's receipt: what was ordered and what happened during its days. */
import type { ReactElement } from 'react';

import type { SerializedTransaction } from '@/types/campaign/SerializedCampaign';

import { campaignLogLine } from '@/components/campaign/campaignLogLine';
import {
  CampaignLogWords,
  useReadableMessage,
} from '@/components/campaign/CampaignLogRow';
import { LogHeading } from '@/components/ui/Log';
import { KindLogRow } from '@/components/ui/LogKind';
import {
  formatCampaignDate,
  withCampaignDates,
} from '@/lib/campaign/campaignCalendar';

import { orderHeading, orderResults } from './soloRecoveryModel';

/** One thing that happened: icon, day, who or what, and how it went. */
function ResultRow({
  day,
  text,
}: {
  readonly day?: string;
  readonly text: string;
}): ReactElement {
  const message = withCampaignDates(useReadableMessage()(text));
  const { kind, parts } = campaignLogLine('personnel', message);
  return (
    <KindLogRow
      kind={kind}
      word={parts.some((part) => part.kind === kind) ? '' : undefined}
      title={message}
      text={
        <>
          {day && (
            <>
              <span className="text-text-theme-secondary tabular-nums">
                {formatCampaignDate(day)}
              </span>{' '}
            </>
          )}
          <CampaignLogWords parts={parts} rowKind={kind} />
        </>
      }
    />
  );
}

export function SoloOrderResults({
  order,
}: {
  readonly order: SerializedTransaction;
}): ReactElement {
  const { title, days } = orderHeading(useReadableMessage()(order.description));
  return (
    <>
      <LogHeading className="flex justify-between gap-3 rounded">
        <span className="min-w-0 break-words">{title}</span>{' '}
        <span className="shrink-0 tabular-nums">{days}</span>
      </LogHeading>
      <ul>
        {orderResults(order.notes ?? []).map((result, index) => (
          <li key={index}>
            <ResultRow {...result} />
          </li>
        ))}
      </ul>
    </>
  );
}
