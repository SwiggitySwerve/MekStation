/** Log messages the campaign's own log and the shared log both write. */

import { factionName } from '@/lib/campaign/factionName';
import { formatCBills } from '@/types/campaign/Money';

/** A hire, with its price unless it was free. */
export const hiredMessage = (name: string, cost: number): string =>
  cost ? `Hired ${name} for ${formatCBills(cost)}` : `Hired ${name}`;

/** Names the employer unless the contract's own name does. */
export const acceptedContractMessage = (
  name: string,
  employerId: string,
): string => {
  const employer = factionName(employerId);
  return name.includes(employer)
    ? `Accepted contract ${name}`
    : `Accepted contract ${name} for ${employer}`;
};
