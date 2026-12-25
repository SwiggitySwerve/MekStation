/**
 * Shows a friend who came through the home door only the game they were let in
 * for (HomeDoorGuest.tsx). Everyone else gets the page as it is, and does not
 * load that screen.
 */
import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';

import { LoadingState } from '@/components/ui';

const HomeDoorGuest = dynamic(
  () => import('./HomeDoorGuest').then((module) => module.HomeDoorGuest),
  { ssr: false, loading: () => <LoadingState message="Joining the game..." /> },
);

/** The door sets this cookie when it admits someone. It grants nothing. */
function isAtHomeDoor(): boolean {
  return /(^|; )mekstation_door=1(;|$)/.test(document.cookie);
}

const noSubscription = (): (() => void) => () => undefined;

export function HomeDoorGate({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  const atDoor = useSyncExternalStore(
    noSubscription,
    isAtHomeDoor,
    () => false,
  );
  return atDoor ? <HomeDoorGuest>{children}</HomeDoorGuest> : <>{children}</>;
}
