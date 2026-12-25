/** The battles to go back to, above the finished ones on the Games page. */
import Link from 'next/link';
import { useState } from 'react';

import { Button, buttonClasses, Card } from '@/components/ui';
import { KindSign } from '@/components/ui/LogKind';
import { formatRelativeTime } from '@/utils/formatting/dateTimeUtils';

import { useUnfinishedBattles } from './useUnfinishedBattles';

const NEWEST = 5;

export function UnfinishedBattleList(): React.ReactElement | null {
  const [all, setAll] = useState(false);
  // One more than is shown tells whether there are more.
  const battles = useUnfinishedBattles({ limit: all ? undefined : NEWEST + 1 });
  if (!battles?.length) return null;
  const shown = all ? battles : battles.slice(0, NEWEST);

  return (
    <section className="mb-6" aria-labelledby="unfinished-battles">
      <h2
        id="unfinished-battles"
        className="text-text-theme-primary mb-2 text-lg font-semibold"
      >
        Unfinished Battles
      </h2>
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
      {!all && battles.length > NEWEST && (
        <Button className="mt-2" onClick={() => setAll(true)}>
          Show All
        </Button>
      )}
    </section>
  );
}
