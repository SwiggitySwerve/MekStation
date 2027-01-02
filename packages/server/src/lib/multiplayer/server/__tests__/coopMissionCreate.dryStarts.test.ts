/**
 * Where the units of a shared mission start: on a generated map nobody in
 * water, on any other map where they always did.
 */
import assert from 'node:assert/strict';

import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';

import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;

beforeEach(async () => {
  fixture = await openRouteFixture();
});
afterEach(() => fixture.close());

/** The fixture's mission on the wet valley, told to be generated or not. */
function request(onGeneratedMap: boolean, fogOfWar = false) {
  const { config, coopCampaign, ...rest } = fixture.request;
  const { board } = wetValley();
  return {
    ...rest,
    config: { ...config, mapRadius: board.radius, board, fogOfWar },
    coopCampaign: {
      ...coopCampaign,
      ...(onGeneratedMap && { onGeneratedMap: true as const }),
    },
  };
}

async function launch(body: ReturnType<typeof request>) {
  const response = await post(body, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { missionMatchId } = MissionReplySchema.parse(response.body);
  return {
    missionMatchId,
    events: await fixture.store.getEvents(missionMatchId),
    meta: await fixture.store.getMatchMeta(missionMatchId),
  };
}

describe('where a shared mission starts', () => {
  it.each([false, true])(
    'starts nobody in water on a generated map (hidden: %s)',
    async (hidden) => {
      const { events, meta } = await launch(request(true, hidden));
      expect(wetStarts(events)).toEqual([]);
      // The opening holds the start hexes; that the map was generated is kept
      // and told nowhere.
      expect(JSON.stringify([meta, events])).not.toMatch(
        /onGeneratedMap|preferOpenStarts|"origin"/,
      );
    },
  );

  it('keeps the usual start hexes on a map nobody said was generated', async () => {
    const { events } = await launch(request(false));
    expect(wetStarts(events)).toContain('unit-host');
  });

  it('takes the word in the mission only, not in the settings of a match', async () => {
    const body = request(false);
    const response = await post(
      { ...body, config: { ...body.config, onGeneratedMap: true } },
      fixture.host,
    );
    assert.equal(response.status, 400, JSON.stringify(response.body));
  });

  it('opens the same battle again when it was launched without the word', async () => {
    const first = await launch(request(false));
    const again = await launch(request(true));
    expect(again.missionMatchId).toBe(first.missionMatchId);
    expect(again.events).toEqual(first.events);
  });
});
