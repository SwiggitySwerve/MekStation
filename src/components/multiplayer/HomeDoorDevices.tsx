import { Button, Disclosure } from '@/components/ui';

import { HomeDoorDeviceRows } from './HomeDoorDeviceRows';

const lobby = { Button, Disclosure };

export function HomeDoorDevices({
  inBattle,
  ...props
}: Omit<React.ComponentProps<typeof HomeDoorDeviceRows>, 'lobby'> & {
  readonly inBattle: boolean;
}): React.ReactElement | null {
  return <HomeDoorDeviceRows {...props} lobby={inBattle ? undefined : lobby} />;
}
