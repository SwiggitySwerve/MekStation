/** @spec openspec/specs/encounter-system/spec.md */
import {
  campaignEncounterHref,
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

  it('links a launched mission to its encounter with the campaign and mission', () => {
    expect(
      campaignEncounterHref({
        encounterId: 'enc-1',
        campaignId: 'campaign-1',
        missionId: 'mission-1',
      }),
    ).toBe(
      '/gameplay/encounters/enc-1?campaignId=campaign-1&missionId=mission-1',
    );
    expect(
      campaignEncounterHref({
        encounterId: 'enc/1 #a',
        campaignId: 'campaign 1&x',
        missionId: 'mission?1',
      }),
    ).toBe(
      '/gameplay/encounters/enc%2F1%20%23a?campaignId=campaign+1%26x&missionId=mission%3F1',
    );
  });

  it('carries only concrete campaign and mission values, as the encounter routes read them', () => {
    expect(
      campaignEncounterHref({
        encounterId: 'enc-1',
        campaignId: ' campaign-1 ',
        missionId: '[missionId]',
      }),
    ).toBe('/gameplay/encounters/enc-1?campaignId=campaign-1');
    expect(
      campaignEncounterHref({
        encounterId: 'enc-1',
        campaignId: '',
        missionId: 'mission-1',
      }),
    ).toBe('/gameplay/encounters/enc-1?missionId=mission-1');
  });
});
