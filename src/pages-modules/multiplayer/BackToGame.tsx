import { Button } from '@/components/ui';
import { homeEntry } from '@/lib/multiplayer/homeDoorStatus';

import { navigateHomeEntry } from './HomeDoorReturn';

/** Leave this app screen: the door sends a guest on to their game. */
export function BackToGame({
  matchId,
}: {
  readonly matchId?: string;
}): React.ReactElement {
  return (
    <Button onClick={() => navigateHomeEntry(homeEntry(matchId))}>
      Back to the Game
    </Button>
  );
}
