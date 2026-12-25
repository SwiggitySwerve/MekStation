import type { NextRouter } from 'next/router';

import {
  buildEncounterBreadcrumbs,
  buildEncounterDetailHref,
  buildEncounterForceSelectionHref,
  buildEncounterPreBattleHref,
  buildEncounterQuickSimHref,
  encounterForceSelectionSideFromRouter,
  encounterRouteIdentityFromRouter,
} from '../encounterRouteIdentity';

type EncounterRouter = Pick<NextRouter, 'asPath' | 'query'>;

function routerWith(
  query: NextRouter['query'],
  asPath: string,
): EncounterRouter {
  return { query, asPath };
}

describe('encounter route identity', () => {
  it('prefers parsed router values when every source is populated', () => {
    const identity = encounterRouteIdentityFromRouter(
      routerWith(
        {
          id: 'query-encounter',
          campaignId: 'query-campaign',
          missionId: 'query-mission',
        },
        '/gameplay/encounters/as-path-encounter?campaignId=as-path-campaign&missionId=as-path-mission',
      ),
      {
        pathname: '/gameplay/encounters/browser-encounter',
        search: '?campaignId=browser-campaign&missionId=browser-mission',
      },
    );

    expect(identity).toEqual({
      encounterId: 'query-encounter',
      campaignId: 'query-campaign',
      missionId: 'query-mission',
    });
  });

  it('recovers the encounter and campaign linkage from the browser URL', () => {
    const identity = encounterRouteIdentityFromRouter(
      routerWith({}, '/gameplay/encounters/[id]'),
      {
        pathname: '/gameplay/encounters/encounter%20one',
        search: '?campaignId=campaign-one&missionId=mission-one',
      },
    );

    expect(identity).toEqual({
      encounterId: 'encounter one',
      campaignId: 'campaign-one',
      missionId: 'mission-one',
    });
  });

  it('falls back to the concrete router path when the browser URL is unavailable', () => {
    const identity = encounterRouteIdentityFromRouter(
      routerWith(
        { id: '[id]', campaignId: '[campaignId]' },
        '/gameplay/encounters/as-path-encounter/pre-battle?campaignId=as-path-campaign&missionId=as-path-mission',
      ),
      { pathname: '', search: '' },
    );

    expect(identity).toEqual({
      encounterId: 'as-path-encounter',
      campaignId: 'as-path-campaign',
      missionId: 'as-path-mission',
    });
  });

  it('rejects missing, placeholder, and non-encounter identities', () => {
    expect(
      encounterRouteIdentityFromRouter(
        routerWith(
          { id: '[id]' },
          '/gameplay/encounters/%5Bid%5D?campaignId=%5BcampaignId%5D',
        ),
        { pathname: '/api/encounters/server-encounter', search: '' },
      ),
    ).toEqual({
      encounterId: null,
      campaignId: null,
      missionId: null,
    });
  });

  it('resolves nothing on the server shape while the client shape recovers the id', () => {
    // The SSR pass of a statically optimized dynamic page sees an empty
    // query, the literal [id] asPath template, and no window — identity is
    // unresolvable there, while the client's first render recovers it from
    // window.location. This divergence is why SSR-rendered markup (the
    // pre-battle loading branch's back link) must never embed the resolved
    // identity: React 19 reports the href mismatch and refuses to patch it.
    const serverShape = routerWith({}, '/gameplay/encounters/[id]');

    expect(
      encounterRouteIdentityFromRouter(serverShape, {
        pathname: '',
        search: '',
      }),
    ).toEqual({
      encounterId: null,
      campaignId: null,
      missionId: null,
    });

    expect(
      encounterRouteIdentityFromRouter(serverShape, {
        pathname: '/gameplay/encounters/encounter-one',
        search: '?campaignId=campaign-one',
      }).encounterId,
    ).toBe('encounter-one');
  });

  it('recovers a force-selection side from the concrete browser URL', () => {
    expect(
      encounterForceSelectionSideFromRouter(
        routerWith({}, '/gameplay/encounters/[id]/select-force'),
        {
          pathname: '/gameplay/encounters/encounter-one/select-force',
          search: '?type=opponent',
        },
      ),
    ).toBe('opponent');
  });

  it('rejects missing and unsupported force-selection sides', () => {
    expect(
      encounterForceSelectionSideFromRouter(
        routerWith(
          { type: 'spectator' },
          '/gameplay/encounters/encounter-one/select-force?type=guest',
        ),
        { pathname: '', search: '?type=host' },
      ),
    ).toBeNull();
  });

  it('preserves campaign linkage in detail and force-selection links', () => {
    const linkage = {
      campaignId: 'campaign one',
      missionId: 'mission/one',
    };

    expect(buildEncounterDetailHref('encounter/one', linkage)).toBe(
      '/gameplay/encounters/encounter%2Fone?campaignId=campaign+one&missionId=mission%2Fone',
    );
    expect(
      buildEncounterForceSelectionHref('encounter/one', 'opponent', linkage),
    ).toBe(
      '/gameplay/encounters/encounter%2Fone/select-force?campaignId=campaign+one&missionId=mission%2Fone&type=opponent',
    );
  });
});

describe('encounter page links', () => {
  const linkage = { campaignId: 'campaign one', missionId: 'mission/one' };
  const query = '?campaignId=campaign+one&missionId=mission%2Fone';

  it('build every encounter page from one escaped path and the route linkage', () => {
    expect(buildEncounterDetailHref('enc/1', linkage)).toBe(
      `/gameplay/encounters/enc%2F1${query}`,
    );
    expect(buildEncounterPreBattleHref('enc/1', linkage)).toBe(
      `/gameplay/encounters/enc%2F1/pre-battle${query}`,
    );
    expect(buildEncounterQuickSimHref('enc/1', linkage)).toBe(
      `/gameplay/encounters/enc%2F1/sim${query}`,
    );
  });

  it('leave a standalone encounter link without a query', () => {
    for (const standalone of [
      {},
      { campaignId: null, missionId: null },
      { campaignId: undefined, missionId: undefined },
    ]) {
      expect(buildEncounterDetailHref('enc-1', standalone)).toBe(
        '/gameplay/encounters/enc-1',
      );
      expect(buildEncounterPreBattleHref('enc-1', standalone)).toBe(
        '/gameplay/encounters/enc-1/pre-battle',
      );
      expect(buildEncounterQuickSimHref('enc-1', standalone)).toBe(
        '/gameplay/encounters/enc-1/sim',
      );
    }
    expect(buildEncounterForceSelectionHref('enc-1', 'player', {})).toBe(
      '/gameplay/encounters/enc-1/select-force?type=player',
    );
  });

  it('carry each linkage value on its own', () => {
    expect(buildEncounterDetailHref('enc-1', { campaignId: 'camp-1' })).toBe(
      '/gameplay/encounters/enc-1?campaignId=camp-1',
    );
    expect(buildEncounterDetailHref('enc-1', { missionId: 'mission-1' })).toBe(
      '/gameplay/encounters/enc-1?missionId=mission-1',
    );
  });

  it('normalize raw route query values before carrying them', () => {
    expect(
      buildEncounterPreBattleHref('enc-1', {
        campaignId: ['  camp-1  ', 'camp-2'],
        missionId: '   ',
      }),
    ).toBe('/gameplay/encounters/enc-1/pre-battle?campaignId=camp-1');
    expect(
      buildEncounterDetailHref('enc-1', {
        campaignId: ' campaign-1 ',
        missionId: '[missionId]',
      }),
    ).toBe('/gameplay/encounters/enc-1?campaignId=campaign-1');
    expect(
      buildEncounterQuickSimHref('enc-1', {
        campaignId: '[campaignId]',
        missionId: [],
      }),
    ).toBe('/gameplay/encounters/enc-1/sim');
  });

  it('end the encounter trail at the encounter or at its child page', () => {
    const trail = [
      { label: 'Home', href: '/' },
      { label: 'Gameplay', href: '/gameplay' },
      { label: 'Encounters', href: '/gameplay/encounters' },
    ];
    expect(buildEncounterBreadcrumbs('Night Raid')).toEqual([
      ...trail,
      { label: 'Night Raid' },
    ]);
    expect(
      buildEncounterBreadcrumbs('Night Raid', {
        label: 'Pre-Battle',
        encounterHref: '/gameplay/encounters/enc-1?campaignId=camp-1',
      }),
    ).toEqual([
      ...trail,
      {
        label: 'Night Raid',
        href: '/gameplay/encounters/enc-1?campaignId=camp-1',
      },
      { label: 'Pre-Battle' },
    ]);
  });
});
