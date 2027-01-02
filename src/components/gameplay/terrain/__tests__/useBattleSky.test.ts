import { renderHook } from '@testing-library/react';

import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import {
  AUDIENCES,
  framesFor,
  deviceView,
  hostedFogBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { viewSession } from '@/lib/battle-session/fogView/viewSession';
import {
  FIRST_RECIPE,
  forgetHeldSandboxSetup,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { TerrainType } from '@/types/gameplay';
import { boardHexes, hexagonOf } from '@/utils/gameplay/boardShape';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import { CLIMATE_SKY, skyOf } from '../climateSky';
import { useBattleSky } from '../useBattleSky';

/** The recorded battle, fought on snow at night. */
const battle: readonly IGameEvent[] = hostedFogBattle('m').map(
  (event, i): IGameEvent => {
    if (i > 0) return event;
    const payload = event.payload as IGameCreatedPayload;
    return {
      ...event,
      payload: {
        ...payload,
        hexTerrain: boardHexes(hexagonOf(12)).map((coordinate) => ({
          coordinate,
          elevation: 0,
          features: [{ type: TerrainType.Snow, level: 1 }],
        })),
        config: {
          ...payload.config,
          environmentalConditions: {
            light: 'dusk',
            precipitation: 'none',
            fog: 'none',
            blowingSand: false,
            wind: 'none',
            gravity: 1,
            atmosphere: 'standard',
            temperature: 'normal',
          },
        },
      },
    };
  },
);
const skyIn = (session: Parameters<typeof useBattleSky>[0]) =>
  renderHook(() => useBattleSky(session)).result.current;
const UNIT = {
  unitId: 'u',
  designation: 'Unit',
  tonnage: 50,
  bv: 1000,
  pilot: null,
};
const sandboxOn = (climate: 'airless' | 'desert') =>
  saveSandboxSetup({
    version: 1,
    player: [UNIT],
    opponent: [UNIT],
    seed: 1,
    map: {
      kind: 'generated',
      recipe: { ...FIRST_RECIPE, site: { ...FIRST_RECIPE.site, climate } },
    },
  });

afterEach(() => {
  forgetHeldSandboxSetup();
  localStorage.clear();
});

describe('the sky of a battle', () => {
  it('is the same for the host, each guest and a watcher, from first to last', () => {
    // The host has made another map since, in this browser.
    sandboxOn('desert');
    const host = skyIn({ id: 'm', events: battle });
    expect(host).toBe(skyOf('frozen', { light: 'dusk' }));
    for (const audience of AUDIENCES) {
      const frames = framesFor(audience, battle);
      for (const known of [1, 80, battle.length]) {
        const view = deviceView(frames.slice(0, known));
        expect(skyIn(viewSession('m', view, []))).toBe(host);
      }
    }
  });

  it('follows the map of the sandbox, which records no conditions', () => {
    sandboxOn('airless');
    expect(skyIn({ id: SANDBOX_BATTLE_ID, events: [] })).toBe(
      CLIMATE_SKY.airless,
    );
  });

  it('is temperate without an opening', () => {
    expect(skyIn({ id: 'm', events: battle.slice(1) })).toEqual(
      CLIMATE_SKY.temperate,
    );
  });
});
