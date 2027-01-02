import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { Notice } from '@/components/ui/Notice';
import { playerLabel } from '@/lib/multiplayer/playerLabel';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';

import { teamSize } from './teamSize';

/** Keep the goal and who decides it together. Gaps separate facts even when rows wrap. */
export function MatchSummary({
  seats,
  match,
  authority,
}: ILobbyUpdated & { readonly authority?: string }): React.ReactElement {
  const playing = seats.filter(isPlayingSeat);
  const filled = playing.filter((seat) => seat.kind === 'ai' || seat.occupant);
  const severalUnits = (match?.unitsPerPlayer ?? 1) > 1;
  return (
    <ul
      data-testid="match-setup"
      className="text-text-theme-primary flex flex-wrap gap-x-4 text-sm [overflow-wrap:anywhere]"
    >
      <li>
        {teamSize(seats)}
        {severalUnits && ' Units'}
      </li>
      <li>
        {filled.length} of {playing.length} Seats Filled
      </li>
      {severalUnits && !match?.roles && (
        <li>Up to {match?.unitsPerPlayer} Units per Player</li>
      )}
      {match && (
        <>
          {/* The picture of a board says how large it is. */}
          {!match.boardHash && <li>Map Radius {match.mapRadius} Hexes</li>}
          <li>{match.goal}</li>
          {authority && (
            <li id="lobby-result-authority" className="font-normal">
              {authority}
            </li>
          )}
          {match.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </>
      )}
    </ul>
  );
}

export function resultAuthority(
  match: ILobbyUpdated['match'],
  isHost: boolean,
): string | undefined {
  switch (match?.roles?.result) {
    case 'rules':
      return 'The rules decide the result.';
    case 'host':
      return isHost
        ? 'You can decide the custom result.'
        : 'The host can decide the custom result.';
    case 'agreement':
      return 'Both sides must agree on a custom result.';
    default:
      return undefined;
  }
}

/**
 * Who leads, reveals, goes back and commands, for everybody before the start.
 * The server says who may; this only puts names to it.
 */
export function MatchRoles({
  seats,
  match,
  myPlayerId,
}: Pick<ILobbyUpdated, 'seats' | 'match'> & {
  readonly myPlayerId: string;
}): React.ReactElement | null {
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
      name: seat.occupant ? playerLabel(seat.occupant) : 'AI',
      count: 0,
    };
    current.count += match.units[seat.slotId]?.length ?? 1;
    commands.set(id, current);
  }
  const counts = Array.from(commands, ([id, { name, count }]) => (
    <span key={id} className="block">
      {name} · {count} {count === 1 ? 'Unit' : 'Units'}
    </span>
  ));
  const roles: readonly (readonly [AppIconName, string, React.ReactNode])[] = [
    [
      'star',
      leader && plays ? 'Host' : 'Referee',
      !leader
        ? 'The App'
        : plays
          ? playerLabel(leader)
          : leader.playerId === myPlayerId
            ? 'You are the game master.'
            : `${playerLabel(leader)} runs the battle.`,
    ],
    [
      'eye',
      'Reveals',
      !match.hiddenInformation
        ? 'No Hidden Units'
        : revealer
          ? revealer.playerId === myPlayerId
            ? 'You and the Rules'
            : `The Rules and ${playerLabel(revealer)}`
          : 'Only the Rules',
    ],
    [
      'undo',
      'Can Rewind',
      leader
        ? leader.playerId === myPlayerId
          ? 'You'
          : playerLabel(leader)
        : 'Nobody',
    ],
    [
      'mech',
      'Commands',
      <>
        {counts.length ? counts : 'No Seats Taken'}
        {units > 1 && (
          <span className="block">Up to {units} Units per Player</span>
        )}
      </>,
    ],
  ];
  const owner = onlyCopyOn ?? secrets?.computerOf;
  const computer = owner && `${playerLabel(owner)}’s computer`;
  return (
    <div data-testid="match-roles" className="flex flex-col gap-2 md:gap-3">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm md:grid-cols-4">
        {roles.map(([icon, label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-text-theme-secondary flex items-center gap-2">
              <AppIcon name={icon} size="inline" />
              {label}
            </dt>
            <dd className="text-text-theme-primary font-normal [overflow-wrap:anywhere]">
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
          <p className="text-text-theme-secondary flex items-center gap-2 text-sm">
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
