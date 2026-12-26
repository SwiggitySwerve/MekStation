import { Button } from '@/components/ui';

import { HOME_DOOR_ENTRY } from './HomeDoorReturn';

/** Leave this app screen: the door sends a guest on to their game. */
export function BackToGame(): React.ReactElement {
  return (
    <Button onClick={() => window.location.assign(HOME_DOOR_ENTRY)}>
      Back to the Game
    </Button>
  );
}
