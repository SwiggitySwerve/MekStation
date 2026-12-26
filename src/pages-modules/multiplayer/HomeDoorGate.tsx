/**
 * Shows a friend who came through the home door only the game they were let in
 * for (HomeDoorGuest.tsx). Everyone else gets the page as it is, and does not
 * load that screen.
 */
import dynamic from 'next/dynamic';
import { useState, useSyncExternalStore } from 'react';

import { LoadingState } from '@/components/ui';
import { isAtHomeDoor } from '@/utils/browserPage';

const HomeDoorGuest = dynamic(
  () => import('./HomeDoorGuest').then((module) => module.HomeDoorGuest),
  { ssr: false, loading: () => <LoadingState message="Joining the game..." /> },
);

const noSubscription = (): (() => void) => () => undefined;

export function HomeDoorGate({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  // An expired marker cannot turn an open guest tab into the host's app.
  const [guestPage] = useState(isAtHomeDoor);
  const atDoor = useSyncExternalStore(
    noSubscription,
    () => guestPage,
    () => false,
  );
  return atDoor ? <HomeDoorGuest>{children}</HomeDoorGuest> : <>{children}</>;
}
