import type { ReactElement } from 'react';

import { formatRuleValue } from './ruleDisplay';

/** "+1 → 0", read by screen readers as "+1 to 0". */
export function ValueChange({
  from,
  to,
}: {
  readonly from: unknown;
  readonly to: unknown;
}): ReactElement {
  return (
    <span className="whitespace-nowrap">
      {formatRuleValue(from)}
      <span aria-hidden="true"> → </span>
      <span className="sr-only"> to </span>
      <strong className="font-semibold">{formatRuleValue(to)}</strong>
    </span>
  );
}
