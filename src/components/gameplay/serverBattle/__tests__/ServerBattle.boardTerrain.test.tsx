/**
 * A server battle arrives as a new session after every event. The map draws
 * every hex again for a new terrain list, so it gets one only when a hex
 * changed, and always gets the current ground.
 */
import { render } from '@testing-library/react';

import { hexTerrainFromGrid } from '@/engine/GameEngine.helpers';
import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { GameSide, type IGameSession } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { GameplayMapPanel } from '../../GameplayLayout.mapPanel';
import { ServerBattle } from '../ServerBattle';

jest.mock('../../GameplayLayout.mapPanel', () => ({
  ...jest.requireActual('../../GameplayLayout.mapPanel'),
  GameplayMapPanel: jest.fn(() => null),
}));

type Overrides = NonNullable<IGameSession['currentState']['terrainOverrides']>;

const HEX = { q: 1, r: 0 };
const WALL = { q: 0, r: 1 };
const fire: Overrides = {
  '1,0': { hex: HEX, terrain: 'light_woods,fire' },
};
const smoke: Overrides = {
  '1,0': { hex: HEX, terrain: 'light_woods,smoke' },
};
const standing: Overrides = {
  ...smoke,
  '0,1': { hex: WALL, terrain: 'building', elevation: 2 },
};
const lowered: Overrides = {
  ...smoke,
  '0,1': { hex: WALL, terrain: 'building', elevation: 1 },
};
const collapsed: Overrides = {
  ...smoke,
  '0,1': { hex: WALL, terrain: 'rubble', elevation: 1 },
};

it('gives the map a new terrain list for a changed hex and for nothing else', () => {
  const { session, deployment } = open({
    sequencedTurns: true,
    damaged: false,
  });
  /** The session as the next event or a new connection brings it. */
  const received = (terrainOverrides?: Overrides): IGameSession =>
    JSON.parse(
      JSON.stringify({
        ...session,
        currentState: { ...session.currentState, terrainOverrides },
      }),
    );
  const view = (next: IGameSession) => (
    <ServerBattle
      session={next}
      playerAdapted={deployment.playerAdapted}
      activeUnitId={null}
      gate={{ available: true }}
      details={null}
      onOrder={jest.fn()}
      mode="hosted"
      playerSide={GameSide.Player}
    />
  );
  const drawn = () =>
    jest.mocked(GameplayMapPanel).mock.calls.at(-1)![0].hexTerrain;

  const { rerender } = render(view(received()));
  let before = drawn();
  expect(before.length).toBeGreaterThan(0);
  // The last one takes everything back, as a rewound match does.
  const steps = [fire, smoke, standing, lowered, collapsed, undefined];
  for (const overrides of steps) {
    const changed = received(overrides);
    rerender(view(changed));
    const after = drawn();
    expect(after).not.toBe(before);
    expect(after).toEqual(
      hexTerrainFromGrid(createRecoveredGridFromSession(changed)),
    );
    rerender(view(received(overrides)));
    expect(drawn()).toBe(after);
    before = after;
  }
});
