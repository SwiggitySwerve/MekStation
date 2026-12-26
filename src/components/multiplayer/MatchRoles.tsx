import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { Notice } from '@/components/ui/Notice';
import { playerLabel } from '@/lib/multiplayer/playerLabel';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';

/**
 * Who leads, reveals, goes back and commands, for everybody before the start.
 * The server says who may; this only puts names to it.
 */
export function MatchRoles({
  seats,
  match,
}: Pick<ILobbyUpdated, 'seats' | 'match'>): React.ReactElement | null {
  if (!match?.roles) return null;
  const { goesBack, reveals, secrets, onlyCopyOn } = match.roles;
  const [leader] = goesBack;
  const [revealer] = reveals;
  const plays = seats.some(
    (seat) =>
      isPlayingSeat(seat) && seat.occupant?.playerId === leader?.playerId,
  );
  const units = match.unitsPerPlayer ?? 1;
  const commands = new Map<string | null, { name: string; count: number }>();
  for (const seat of seats.filter(isPlayingSeat)) {
    if (!seat.occupant && seat.kind !== 'ai') continue;
    const id = seat.occupant?.playerId ?? null;
    const current = commands.get(id) ?? {
      name: seat.occupant ? playerLabel(seat.occupant) : 'Computer',
      count: 0,
    };
    current.count += match.units[seat.slotId]?.length ?? 1;
    commands.set(id, current);
  }
  const counts = Array.from(
    commands.values(),
    ({ name, count }) => `${name} ${count} ${count === 1 ? 'Unit' : 'Units'}`,
  ).join(', ');
  const roles: readonly (readonly [AppIconName, string, string])[] = [
    [
      'star',
      'Leads',
      !leader
        ? 'The App as Referee'
        : plays
          ? playerLabel(leader)
          : `${playerLabel(leader)} as Game Master`,
    ],
    [
      'eye',
      'Reveals',
      !match.hiddenInformation
        ? 'No Hidden Units'
        : revealer
          ? `The Rules and ${playerLabel(revealer)}`
          : 'Only the Rules',
    ],
    ['undo', 'Goes Back', leader ? playerLabel(leader) : 'Nobody'],
    [
      'mech',
      'Commands',
      [counts, units > 1 && `Up to ${units} Units per Player`]
        .filter(Boolean)
        .join(' · ') || 'No Seats Taken',
    ],
  ];
  const owner = onlyCopyOn ?? secrets?.computerOf;
  const computer = owner && `${playerLabel(owner)}’s computer`;
  return (
    <div data-testid="match-roles" className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm lg:grid-cols-4">
        {roles.map(([icon, label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-text-theme-secondary flex items-center gap-1.5">
              <AppIcon name={icon} size="inline" />
              {label}
            </dt>
            <dd className="text-text-theme-primary font-medium [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {onlyCopyOn ? (
        <Notice tone="warning">
          The battle {secrets ? 'and its secrets exist' : 'exists'} only on{' '}
          {computer}. If it fails, the battle is lost.
        </Notice>
      ) : (
        secrets && (
          <p className="text-text-theme-secondary flex items-center gap-1.5 text-sm">
            <AppIcon name="lock" size="inline" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              Secrets are stored on {computer} until the end.
            </span>
          </p>
        )
      )}
    </div>
  );
}
