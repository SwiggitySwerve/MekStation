/** Reads and the rest order shared by the Solo recovery-day suites. */
import type { freshAccess } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { orderRows } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';

import { recoverSoloCampaign } from '../../authority/soloRecovery';

export type Access = ReturnType<typeof freshAccess>;

export const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;

/** The desk's offered rest of this many days, with the desk that offers it. */
export function quoteFor(access: Access, days: number) {
  const desk = soloOperationDesk(access);
  const title = days === 1 ? 'Rest for one day' : `Rest for ${days} days`;
  return { desk, quote: desk.recovery!.find((row) => row.title === title)! };
}

export function accept(
  access: Access,
  { desk, quote }: ReturnType<typeof quoteFor>,
) {
  recoverSoloCampaign(access, {
    kind: 'Recover',
    quoteId: quote.id,
    expected: desk.head,
  });
}

export const facts = (access: Access) => ({
  desk: soloOperationDesk(access),
  body: body(access),
});

export const receiptNotes = (access: Access) =>
  orderRows(soloOperationDesk(access).transactions).at(-1)!.notes ?? [];
