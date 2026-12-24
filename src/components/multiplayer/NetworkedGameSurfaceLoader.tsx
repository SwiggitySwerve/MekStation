/**
 * The hosted battle screen for pages that open before a battle does. It holds
 * the map, the rules and the equipment catalog, more than the rest of such a
 * page together, so the page draws first and fetches it in the background.
 */
import dynamic from 'next/dynamic';
import { useEffect } from 'react';

import { LoadingState } from '@/components/ui';

const load = () => import('@/components/multiplayer/NetworkedGameSurface');

export const NetworkedGameSurface = dynamic(
  () => load().then((module) => module.NetworkedGameSurface),
  { loading: () => <LoadingState message="Loading battle..." /> },
);

/** Fetch the battle screen now, so a battle that starts does not wait. */
export function usePreloadedGameSurface(): void {
  useEffect(() => {
    // A failed fetch is tried again when the battle opens.
    load().catch(() => undefined);
  }, []);
}
