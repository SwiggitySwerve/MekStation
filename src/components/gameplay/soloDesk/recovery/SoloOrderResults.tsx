/** One order's receipt: what was ordered and what happened during its days. */
import type { ReactElement } from 'react';

import type { SerializedTransaction } from '@/types/campaign/SerializedCampaign';

import { campaignLogLine } from '@/components/campaign/campaignLogLine';
import {
  CampaignLogWords,
  useReadableMessage,
} from '@/components/campaign/CampaignLogRow';

/** One line of a receipt. The day in front of it stays text, so the message
 * after it is still read from its start. */
function Line({ text }: { readonly text: string }): ReactElement {
  const readable = useReadableMessage();
  const [, day, said] = /^(\d{4}-\d{2}-\d{2}: )?([\s\S]*)$/.exec(text)!;
  return (
    <>
      {day}
      <CampaignLogWords
        parts={campaignLogLine('personnel', readable(said)).parts}
      />
    </>
  );
}

export function SoloOrderResults({
  order,
}: {
  readonly order: SerializedTransaction;
}): ReactElement {
  return (
    <>
      <p className="text-text-theme-primary break-words">
        <Line text={order.description} />
      </p>
      <ul className="text-text-theme-secondary mt-1 list-disc space-y-0.5 pl-5 break-words">
        {order.notes?.map((line, index) => (
          <li key={index}>
            <Line text={line} />
          </li>
        ))}
      </ul>
    </>
  );
}
