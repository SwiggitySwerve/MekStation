/** The hosted board of a battle that arrives as a view of what one knows. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { IGameEvent, IGameSession } from '@/types/gameplay';

import {
  fogBattle,
  framesFor,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { foggedContactOf } from '@/lib/battle-session/fogView/foggedContact';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { GameEventType, GameSide } from '@/types/gameplay';
import { FOG_FRAME_TYPE, type FogAudience } from '@/types/gameplay/FogView';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

const RECORD = fogBattle();
const END = RECORD.findIndex(({ type }) => type === GameEventType.GameEnded);

/** The frames of the whole battle: each one depends only on what came before. */
const FRAMES = new Map<FogAudience, ReturnType<typeof framesFor>>();
function battleFrames(audience: FogAudience): ReturnType<typeof framesFor> {
  const frames = FRAMES.get(audience) ?? framesFor(audience, RECORD);
  FRAMES.set(audience, frames);
  return frames;
}

/** The battle on the device of `audience` after `steps` recorded events. */
function mirror(audience: FogAudience, steps: number): IGameSession {
  const events = battleFrames(audience)
    .slice(0, steps)
    .flatMap((frame, sequence) =>
      frame
        ? [
            {
              ...RECORD[sequence]!,
              sequence,
              type: FOG_FRAME_TYPE,
              payload: frame,
            } as unknown as IGameEvent,
          ]
        : [],
    );
  const result = buildMirrorSessionGated(events);
  if (result.kind !== 'view') throw new Error(result.kind);
  return result.session;
}

/** The first moment at which `is` holds for what the audience knows. */
function firstWhen(
  audience: FogAudience,
  is: (session: IGameSession) => boolean,
): IGameSession {
  for (let steps = 2; steps < END; steps += 1) {
    const session = mirror(audience, steps);
    if (is(session)) return session;
  }
  throw new Error('It never happens in this battle.');
}

function show(session: IGameSession, spectator: boolean) {
  render(
    <NetworkedGameSurface
      mirrorSession={session}
      mirrorEvents={session.events}
      seats={[]}
      playerId={spectator ? 'watcher' : 'blue'}
      verifiedLocalSide={spectator ? undefined : GameSide.Player}
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
      fitViewport
      spectator={spectator}
    />,
  );
}

const tokenIds = () =>
  screen
    .queryAllByTestId(/^unit-token-/)
    .map((token) => token.getAttribute('data-testid')!.slice(11));

describe('the board of a battle with hidden information', () => {
  it('shows a watcher the shared board with only what both sides know', () => {
    show(mirror('watcher', 3), true);
    expect(screen.queryByTestId('unit-token-red-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('unit-token-blue-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('spectator-indicator')).toBeInTheDocument();
  });

  it('shows a watcher the units once both sides know them', () => {
    const met = firstWhen(
      'watcher',
      ({ currentState }) => Object.keys(currentState.units).length > 1,
    );
    show(met, true);
    expect(new Set(tokenIds())).toEqual(
      new Set(Object.keys(met.currentState.units)),
    );
  });

  it('gives a card, not a record sheet, until a unit is known exactly', () => {
    const steps = new Map<string, ReturnType<typeof foggedContactOf>>();
    for (let step = 2; step < END; step += 1) {
      const { currentState } = mirror(GameSide.Player, step);
      const contact = currentState.fogView!.contacts['red-1'];
      if (!contact?.seen || steps.has(contact.detail)) continue;
      steps.set(contact.detail, foggedContactOf(currentState, 'red-1'));
    }
    expect(steps.get('contact')).toEqual({
      lastKnown: expect.anything(),
      inSight: { identified: false, armorPercent: null },
    });
    expect(steps.get('identified')).toMatchObject({
      inSight: { identified: true },
    });
    expect(steps.get('exact')).toBeNull();
  });
});
