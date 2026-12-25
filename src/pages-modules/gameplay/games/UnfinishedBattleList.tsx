/** The battles to go back to, above the finished ones on the Games page. */
import Link from 'next/link';

import { Button, buttonClasses, Card, Notice } from '@/components/ui';
import { KindSign } from '@/components/ui/LogKind';
import { formatRelativeTime } from '@/utils/formatting/dateTimeUtils';

import type { IUnfinishedBattles } from './useUnfinishedBattles';

/** The page shows this many until the player asks for all. */
export const NEWEST = 5;

export function UnfinishedBattleList({
  battles,
  incomplete,
  retry,
  all,
  onShowAll,
}: IUnfinishedBattles & {
  /** Whether every battle is shown, or the newest only. */
  readonly all: boolean;
  readonly onShowAll: () => void;
}): React.ReactElement | null {
  if (!battles || (battles.length === 0 && !incomplete)) return null;
  const shown = all ? battles : battles.slice(0, NEWEST);

  return (
    <section className="mb-6" aria-labelledby="unfinished-battles">
      <h2
        id="unfinished-battles"
        className="text-text-theme-primary mb-2 text-lg font-semibold"
      >
        Unfinished Battles
      </h2>
      {shown.length > 0 && (
        <Card className="!p-0">
          <ul className="divide-border-theme-subtle divide-y">
            {shown.map((battle, index) => (
              <li
                key={battle.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
                data-testid={`unfinished-battle-${battle.id}`}
              >
                <div className="min-w-0">
                  <h3
                    id={`unfinished-${battle.id}`}
                    className="text-text-theme-primary font-medium [overflow-wrap:anywhere]"
                  >
                    {battle.name}
                  </h3>
                  <p className="text-text-theme-secondary flex flex-wrap gap-x-4 text-sm">
                    <span>
                      <KindSign kind="turns" word="Turn:" /> {battle.turn},{' '}
                      {battle.phase}
                    </span>
                    <span title={new Date(battle.lastPlayed).toLocaleString()}>
                      Last Played: {formatRelativeTime(battle.lastPlayed)}
                    </span>
                  </p>
                </div>
                <Link
                  prefetch={false}
                  href={battle.href}
                  id={`continue-${battle.id}`}
                  aria-labelledby={`continue-${battle.id} unfinished-${battle.id}`}
                  className={`${buttonClasses(index === 0 ? 'primary' : 'secondary')} shrink-0`}
                >
                  Continue
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {!all && battles.length > NEWEST && (
        <Button className="mt-2" onClick={onShowAll}>
          Show All
        </Button>
      )}
      {incomplete && (
        <Notice
          tone="warning"
          className="mt-2"
          action={<Button onClick={retry}>Retry</Button>}
        >
          Some unfinished battles could not be loaded.
        </Notice>
      )}
    </section>
  );
}
