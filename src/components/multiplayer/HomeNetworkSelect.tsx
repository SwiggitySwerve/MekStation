/** The choice of home network, asked only when this computer is on several. */
import { Select } from '@/components/ui';

import type { IDoorState } from './useHomeDoor';

/** The only address there is, or the picked one. */
export function homeAddress(
  addresses: IDoorState['addresses'],
  picked: string,
): string {
  return addresses.length === 1 ? (addresses[0]?.address ?? '') : picked;
}

export function HomeNetworkSelect({
  addresses,
  picked,
  onPick,
  inRow = false,
}: {
  readonly addresses: IDoorState['addresses'];
  readonly picked: string;
  readonly onPick: (address: string) => void;
  /** Low and without a visible label, to stand in a line of text. */
  readonly inRow?: boolean;
}): React.ReactElement | null {
  if (addresses.length === 0)
    return <span>This computer has no home network address.</span>;
  if (addresses.length === 1) return null;
  const select = (
    <Select
      {...(inRow
        ? { 'aria-label': 'Network', variant: 'compact' }
        : { label: 'Network' })}
      value={picked}
      onChange={(event) => onPick(event.target.value)}
      placeholder="Choose Your Home Network"
      options={addresses.map((entry) => ({
        value: entry.address,
        label: `${entry.name}: ${entry.address}`,
      }))}
    />
  );
  return inRow ? <div className="w-72 max-w-full">{select}</div> : select;
}
