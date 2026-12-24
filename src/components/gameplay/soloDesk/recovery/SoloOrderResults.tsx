/** One order's receipt: what was ordered and what happened during its days. */
import type { ReactElement } from 'react';

import type { SerializedTransaction } from '@/types/campaign/SerializedCampaign';

export function SoloOrderResults({
  order,
}: {
  readonly order: SerializedTransaction;
}): ReactElement {
  return (
    <>
      <p className="text-text-theme-primary break-words">{order.description}</p>
      <ul className="text-text-theme-secondary mt-1 list-disc space-y-0.5 pl-5 break-words">
        {order.notes?.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </>
  );
}
