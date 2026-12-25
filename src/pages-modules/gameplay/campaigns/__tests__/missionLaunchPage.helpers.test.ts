import type { ICampaign } from '@/types/campaign/Campaign';

import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { TerrainPreset, type IImportedBoard } from '@/types/encounter';

import {
  buildLaunchEncounter,
  missionMap,
  missionRouteIdFromPath,
  routeParam,
  searchParam,
} from '../missionLaunchPage.helpers';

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
    const board: IImportedBoard = {
      name: 'Lakes',
      radius: 5,
      width: 11,
      height: 11,
      hexesOutside: 0,
      hexes: [],
      leftOut: [],
      simplified: [],
    };
    // The weather stays; only the ground is the board's.
    expect(missionMap(battle, { board })).toEqual({ ...own, radius: 5, board });
    // A large force fights on a larger map, but a chosen board keeps its size.
    expect(missionMap(battle, null, 9).radius).toBe(8);
    expect(missionMap(battle, null, 16)).toEqual({ ...own, radius: 11 });
    expect(missionMap(undefined, null, 24).radius).toBe(13);
    expect(missionMap(battle, { board }, 24).radius).toBe(5);
  });

  it('gives the employer’s units room on the map', () => {
    const radius = (sent: number, allies: number) => {
      const battle = {
        id: 'b',
        forceId: 'f',
        role: CombatRole.PATROL,
        enemy: 'Liao',
        scenarioType: 'probe',
        conditions: {},
        strengthPercent: 100,
        offeredOn: '3025-01-03',
        dueOn: '3025-01-10',
        allies: Array(allies).fill({ unitRef: 'griffin-grf-1n', name: 'G' }),
      };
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
      return buildLaunchEncounter(campaign, 'c', 'b', null, sent).mapConfig
        .radius;
    };
    expect(radius(9, 0)).toBe(8);
    expect(radius(9, 2)).toBe(radius(11, 0));
    expect(radius(9, 2)).toBeGreaterThan(8);
  });
});
