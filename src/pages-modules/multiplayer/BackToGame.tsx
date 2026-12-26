import { Button } from '@/components/ui';

/** Leave this app screen: the door sends a guest on to their game. */
export function BackToGame(): React.ReactElement {
  return (
    <Button onClick={() => window.location.assign('/')}>
      Back to the Game
    </Button>
  );
}
