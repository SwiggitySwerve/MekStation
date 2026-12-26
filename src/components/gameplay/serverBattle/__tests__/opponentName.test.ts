import type { IGameSession } from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { GameSide } from '@/types/gameplay';

import { soleOpponentName } from '../opponentName';

const seat = (
  side: string,
  seatNumber: number,
  player: string | null,
  extra: Partial<IMatchSeat> = {},
): IMatchSeat => ({
  slotId: `${side.toLowerCase()}-${seatNumber}`,
  side,
  seatNumber,
  occupant: player ? { playerId: `pid_${player}`, displayName: player } : null,
  kind: 'human',
  ready: true,
  ...extra,
});

const session = (
  units: Record<string, { side: GameSide; controllerPlayerId?: string }> = {
    a: { side: GameSide.Player },
    b: { side: GameSide.Opponent },
  },
) =>
  ({
    units: Object.entries(units).map(([id, { side }]) => ({ id, side })),
    currentState: { units },
  }) as unknown as IGameSession;

const alpha = seat('Alpha', 1, 'Dana');
const bravo = seat('Bravo', 1, 'Cal');
const name = (
  seats: readonly IMatchSeat[],
  extra: Partial<Parameters<typeof soleOpponentName>[0]> = {},
) =>
  soleOpponentName({
    seats,
    session: session(),
    viewerSide: GameSide.Player,
    ...extra,
  });

describe('soleOpponentName', () => {
  it('names the one player across, for either side', () => {
    expect(name([alpha, bravo])).toBe('Cal');
    expect(name([alpha, bravo], { viewerSide: GameSide.Opponent })).toBe(
      'Dana',
    );
  });

  it('names a player who holds every seat across', () => {
    expect(name([alpha, bravo, seat('Bravo', 2, 'Cal')])).toBe('Cal');
  });

  it('names nobody with two players or a computer across', () => {
    expect(name([alpha, bravo, seat('Bravo', 2, 'Eve')])).toBeUndefined();
    expect(
      name([alpha, bravo, seat('Bravo', 2, 'Bot', { kind: 'ai' })]),
    ).toBeUndefined();
    expect(
      name([alpha, seat('Bravo', 1, null, { kind: 'ai' })]),
    ).toBeUndefined();
    expect(name([alpha, bravo, seat('Bravo', 2, null)])).toBeUndefined();
  });

  it('names nobody while a stand-in plays for them', () => {
    const units = {
      a: { side: GameSide.Player },
      b: { side: GameSide.Opponent, controllerPlayerId: 'pid_Dana' },
    };
    expect(name([alpha, bravo], { session: session(units) })).toBeUndefined();
    expect(
      name([alpha, bravo], { awayPlayerIds: ['pid_Cal'] }),
    ).toBeUndefined();
  });

  it.each(['', '   ', 'pid_Cal'])('takes %j for no name', (displayName) => {
    expect(
      name([
        alpha,
        { ...bravo, occupant: { playerId: 'pid_Cal', displayName } },
      ]),
    ).toBeUndefined();
  });

  it('gives the name of whoever moved into the seat', () => {
    expect(name([alpha, seat('Bravo', 1, 'Eve')])).toBe('Eve');
  });

  it('names nobody in a free-for-all or to a watcher', () => {
    expect(name([alpha, bravo, seat('Charlie', 1, 'Eve')])).toBeUndefined();
    expect(name([alpha, bravo], { viewerSide: null })).toBeUndefined();
    expect(
      name([alpha, bravo, seat('Bravo', 2, 'Eve', { kind: 'spectator' })]),
    ).toBe('Cal');
  });

  it('gives the same name when the roster holds only the viewer’s units', () => {
    expect(
      name([alpha, bravo], {
        session: session({ a: { side: GameSide.Player } }),
      }),
    ).toBe('Cal');
  });
});
