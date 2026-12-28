import { AreaTile, Button, Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

interface QuickGameWelcomeProps {
  onStart: () => void;
}

/** The start screen: what a Quick Game is, and the button that begins one. */
export function QuickGameWelcome({
  onStart,
}: QuickGameWelcomeProps): React.ReactElement {
  return (
    <div className="bg-surface-deep flex min-h-full items-center justify-center p-4">
      <Card className="w-full max-w-lg p-8 text-center">
        <div className="mb-6">
          <AreaTile area="quick" size="feature" className="mb-4" />
          <h1 className="text-page mb-2 text-white">Quick Game</h1>
          <p className="text-text-theme-secondary">
            Play a standalone skirmish without campaign setup. Perfect for
            testing units, learning mechanics, or a quick battle.
          </p>
        </div>

        <div className="mb-8 space-y-3 text-left">
          <div className="flex items-start gap-3">
            <div className="rounded-tag mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center bg-emerald-500/20">
              <AppIcon
                name="check"
                size="inline"
                className="text-emerald-400"
              />
            </div>
            <div>
              <p className="text-sm font-normal text-white">
                No persistence required
              </p>
              <p className="text-text-theme-muted text-xs">
                Units exist only for this session
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="rounded-tag mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center bg-emerald-500/20">
              <AppIcon
                name="check"
                size="inline"
                className="text-emerald-400"
              />
            </div>
            <div>
              <p className="text-sm font-normal text-white">
                Auto-generated opponents
              </p>
              <p className="text-text-theme-muted text-xs">
                Balanced forces created for auto-resolve or skirmish play
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="rounded-tag mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center bg-emerald-500/20">
              <AppIcon
                name="check"
                size="inline"
                className="text-emerald-400"
              />
            </div>
            <div>
              <p className="text-sm font-normal text-white">Session replay</p>
              <p className="text-text-theme-muted text-xs">
                Review the battle after completion
              </p>
            </div>
          </div>
        </div>

        <Button
          variant="primary"
          size="lg"
          className="w-full"
          onClick={onStart}
          data-testid="start-quick-game-btn"
        >
          Start Quick Game Setup
        </Button>
      </Card>
    </div>
  );
}
