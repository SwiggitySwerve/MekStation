/** The choice of home network, asked only when this computer is on several. */
import { Select } from '@/components/ui';

import type { IDoorState } from './useHomeDoor';

import { homeAddress, homeNetworkChoices } from './homeNetworkChoices';

export { homeAddress } from './homeNetworkChoices';

export function HomeNetworkSelect({
  addresses,
  picked,
  onPick,
  inRow = false,
  unavailableId,
}: {
  readonly addresses: IDoorState['addresses'];
  readonly picked: string;
  readonly onPick: (address: string) => void;
  /** Low and without a visible label, to stand in a line of text. */
  readonly inRow?: boolean;
  readonly unavailableId?: string;
}): React.ReactElement | null {
  if (addresses.length === 0)
    return (
      <span id={unavailableId}>This computer has no home network address.</span>
    );
  if (addresses.length === 1) return null;
  const select = (
    <Select
      {...(inRow
        ? { 'aria-label': 'Network', variant: 'compact' }
        : { label: 'Network' })}
      value={homeAddress(addresses, picked)}
      onChange={(event) => onPick(event.target.value)}
      placeholder={inRow ? 'Choose Network' : 'Choose Your Home Network'}
      options={homeNetworkChoices(addresses)}
    />
  );
  return inRow ? <div className="w-72 max-w-full">{select}</div> : select;
}
