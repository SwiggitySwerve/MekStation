import type { ICampaign } from '@/types/campaign/Campaign';

import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { TerrainPreset } from '@/types/encounter';

import {
  buildLaunchEncounter,
  missionMap,
  missionRouteIdFromPath,
  routeParam,
  searchParam,
} from '../missionLaunchPage.helpers';
import { BOARD } from './lakesBoard.test-support';

describe('missionLaunchPage.helpers', () => {
  it('uses the first route param value', () => {
    expect(routeParam(['mission-alpha', 'mission-beta'])).toBe('mission-alpha');
    expect(routeParam('mission-alpha')).toBe('mission-alpha');
    expect(routeParam('[missionId]')).toBeNull();
    expect(routeParam(undefined)).toBeNull();
  });

  it('recovers the mission launch id from the path when router.query is sparse', () => {
    expect(
      missionRouteIdFromPath(
        '/gameplay/campaigns/campaign-1/missions/mission-alpha/launch?unit=atlas',
      ),
    ).toBe('mission-alpha');
    expect(
      missionRouteIdFromPath(
        '/gameplay/campaigns/campaign-1/missions/mission%20alpha/launch',
      ),
    ).toBe('mission alpha');
    expect(
      missionRouteIdFromPath('/gameplay/campaigns/campaign-1/mech-bay'),
    ).toBeNull();
  });

  it('recovers concrete query params from the browser search string', () => {
    expect(searchParam('?customizerResult=saved', 'customizerResult')).toBe(
      'saved',
    );
    expect(
      searchParam(
        '?customizerResult=%5BcustomizerResult%5D',
        'customizerResult',
      ),
    ).toBeNull();
    expect(searchParam('?unit=atlas', 'customizerResult')).toBeNull();
  });

  it("fights on the weather's ground unless the host chooses another", () => {
    const battle = {
      id: 'b',
      forceId: 'f',
      role: CombatRole.PATROL,
      enemy: 'Liao',
      scenarioType: 'probe',
      conditions: { weather: 'sandstorm', gravity: 0.8 },
      strengthPercent: 100,
      offeredOn: '3025-01-03',
      dueOn: '3025-01-10',
    } as const;
    const own = missionMap(battle);
    expect(own).toMatchObject({
      radius: 8,
      terrain: TerrainPreset.Rough,
      conditions: { gravity: 0.8 },
    });
    expect(missionMap(battle, { terrain: TerrainPreset.Urban })).toEqual({
      ...own,
      terrain: TerrainPreset.Urban,
    });
    // The weather stays; only the ground is the board's.
    expect(missionMap(battle, { board: BOARD })).toEqual({
      ...own,
      radius: 5,
      board: BOARD,
    });
    // A large force fights on a larger map, but a chosen board keeps its size.
    expect(missionMap(battle, null, 8).radius).toBe(8);
    expect(missionMap(battle, null, 16)).toEqual({ ...own, radius: 12 });
    expect(missionMap(undefined, null, 24).radius).toBe(15);
    expect(missionMap(battle, { board: BOARD }, 24).radius).toBe(5);
  });

  it('gives the employer’s units room on the map', () => {
    const withAllies = (allies: number) => ({
      id: 'b',
      forceId: 'f',
      role: CombatRole.PATROL,
      enemy: 'Liao',
      scenarioType: 'probe' as const,
      conditions: {},
      strengthPercent: 100,
      offeredOn: '3025-01-03',
      dueOn: '3025-01-10',
      allies: Array(allies).fill({ unitRef: 'griffin-grf-1n', name: 'G' }),
    });
    const radius = (sent: number, allies: number) => {
      const battle = withAllies(allies);
      const contract = {
        ...createContract({
          id: 'c',
          name: 'Raid',
          employerId: 'Davion',
          targetId: 'Liao',
        }),
        battles: [battle],
      };
      const campaign = {
        id: 'camp',
        missions: new Map([['c', contract]]),
        options: {},
      } as unknown as ICampaign;
      return buildLaunchEncounter(campaign, 'c', battle, null, sent).mapConfig
        .radius;
    };
    expect(radius(8, 0)).toBe(8);
    expect(radius(8, 2)).toBe(radius(10, 0));
    expect(radius(8, 2)).toBeGreaterThan(8);
    // The preview counts them too, so it draws the map the battle is fought on.
    const previewed = (sent: number, allies: number) =>
      missionMap(withAllies(allies), null, sent).radius;
    expect(previewed(7, 2)).toBe(radius(7, 2));
    expect(previewed(7, 2)).toBe(9);
    expect(radius(7, 2)).toBe(9);
    expect(radius(8, 0)).toBe(8);
  });
});
