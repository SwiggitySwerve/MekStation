/**
 * Real authenticated routes, journal checkpoint and cold SQLite reads for K15.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks } from 'node-mocks-http';
import path from 'node:path';

import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { resolveMissingUnitMaxStates } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import { launchMissionFromPage } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import campaignHandler from '@/pages/api/campaigns/[id]';
import assignedDesignHandler from '@/pages/api/campaigns/[id]/assigned-design';
import createEncounterHandler from '@/pages/api/encounters';
import encounterHandler from '@/pages/api/encounters/[id]';
import hostedLinkHandler from '@/pages/api/encounters/[id]/hosted-link';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '@/services/encounter/EncounterService';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => ({
  ...jest.requireActual<
    typeof import('@/lib/campaign/readiness/canonicalCatalogAdmission')
  >('@/lib/campaign/readiness/canonicalCatalogAdmission'),
  fetchCanonicalCatalogSnapshot: async () =>
    readyCanonicalCatalog(['atlas-as7-d', 'marauder-mad-3r']),
}));

function json(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('K15 durable mission launch checkpoint', () => {
  it.each([
    'double click',
    'lost remote response',
    'checkpoint conflict',
    'lost local response after guarded link',
    'failed link, then a reload with changed picks',
    'lost link reply, then a reload with changed picks',
    'missing announcement, then a reload with changed picks',
  ] as const)(
    'records exactly one encounter after %s and a cold read',
    async (fault) => {
      const fixture = await openRouteFixture();
      const catalogFetch = globalThis.fetch;
      resetCampaignStore();
      useCampaignPersistenceStore.getState().reset();
      resetEncounterService();
      resetEncounterRepository();
      const repository = getEncounterRepository();
      const linked = jest.fn(hostedLinkHandler);
      const ordinaryLaunch = jest.fn();
      const acceptedMatches = new Set<string>();
      let localResponseLost = false;
      const reloads = fault.includes('reload');
      const dropsLinkReply =
        fault === 'lost local response after guarded link' ||
        fault === 'lost link reply, then a reload with changed picks';
      let linkDropped = false;
      // A link that landed, or that failed to announce, is sent again.
      const linkCalls =
        fault === 'lost link reply, then a reload with changed picks' ||
        fault === 'missing announcement, then a reload with changed picks'
          ? 2
          : 1;
      // The create route's announcement fails, then the link route's.
      if (fault === 'missing announcement, then a reload with changed picks')
        jest
          .spyOn(fixture.entry.host, 'announceMissionLaunched')
          .mockRejectedValueOnce(new Error('announcement lost'))
          .mockRejectedValueOnce(new Error('announcement lost'));
      const id = fixture.entry.campaignId;
      const missionId = 'mission-1';
      const store = useCampaignStore();
      const initial = readCampaign(id);
      if (initial.kind !== 'ok') throw new Error('fixture has no campaign');
      const session = createHostCoopSession('ABC234', fixture.entry.matchId);
      storeCoopCampaignToken({
        matchId: fixture.entry.matchId,
        ...fixture.host,
        displayName: 'Host',
      });

      async function campaignRequest(method: 'GET' | 'PUT', body?: unknown) {
        _resetRateLimitBucketsForTests();
        const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
          method,
          query: { id },
          headers: { authorization: `Bearer ${fixture.host.wireToken}` },
        });
        req.body = body;
        await campaignHandler(req, res);
        return json(res.statusCode, res._getJSONData());
      }
      async function encounterRequest(
        handler:
          | typeof encounterHandler
          | typeof createEncounterHandler
          | typeof hostedLinkHandler
          | typeof matchHandler,
        init?: RequestInit,
        encounterId?: string,
      ) {
        const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
          query: encounterId === undefined ? {} : { id: encounterId },
          headers: {
            host: '127.0.0.1:3639',
            ...Object.fromEntries(new Headers(init?.headers).entries()),
          },
        });
        req.method = init?.method ?? 'GET';
        req.body = init?.body ? JSON.parse(String(init.body)) : {};
        await handler(req, res);
        return json(res.statusCode, res._getJSONData());
      }
      let lost = false;
      let conflicted = false;
      const remoteBodies: string[] = [];
      const checkpointBodies: unknown[] = [];
      globalThis.fetch = jest.fn(async (input, init) => {
        const url = String(input);
        if (url === '/api/multiplayer/matches') {
          remoteBodies.push(String(init?.body));
          const response = await post(
            JSON.parse(String(init?.body)),
            fixture.host,
          );
          if (response.status === 201 || response.status === 200) {
            acceptedMatches.add(
              MissionReplySchema.parse(response.body).missionMatchId,
            );
          }
          if (fault === 'lost remote response' && !lost) {
            expect(response.status).toBe(201);
            lost = true;
            throw new Error('response lost after commit');
          }
          return json(response.status, response.body);
        }
        // A launch first asks for the result of every other hosted mission.
        if (url.startsWith('/api/multiplayer/matches/'))
          return encounterRequest(
            matchHandler,
            init,
            decodeURIComponent(url.slice('/api/multiplayer/matches/'.length)),
          );
        if (url.endsWith('/head'))
          return json(
            200,
            resolveCampaignLaunchHead(campaignLaunchHeadPorts(), id),
          );
        if (url.endsWith('/launch-authority'))
          return json(200, {
            kind: 'materialized',
            head: fixture.request.coopCampaign.expectedHead,
            slots: [],
          });
        if (url === '/api/encounters')
          return encounterRequest(createEncounterHandler, init);
        if (url.startsWith('/api/encounters/')) {
          const [encodedId, operation] = url
            .slice('/api/encounters/'.length)
            .split('/');
          const encounterId = decodeURIComponent(encodedId);
          if (operation === 'launch') {
            ordinaryLaunch();
            throw new Error('A co-op mission must use the hosted link');
          }
          if (operation === 'hosted-link') {
            if (
              fault === 'failed link, then a reload with changed picks' &&
              !linkDropped
            ) {
              linkDropped = true;
              throw new Error('The link request never reached the server');
            }
            const response = await encounterRequest(linked, init, encounterId);
            if (dropsLinkReply && response.ok && !localResponseLost) {
              localResponseLost = true;
              throw new Error(
                'Local launch response lost after the hosted link committed',
              );
            }
            return response;
          }
          return encounterRequest(encounterHandler, init, encounterId);
        }
        if (url === `/api/campaigns/${id}`) {
          if (init?.method === 'PUT') {
            checkpointBodies.push(JSON.parse(String(init.body)));
            if (fault === 'checkpoint conflict' && !conflicted) {
              conflicted = true;
              const current = readCampaign(id);
              if (current.kind !== 'ok') throw new Error('missing source');
              const competing = await campaignRequest('PUT', {
                envelope: {
                  ...current.record,
                  version: current.record.version + 1,
                  body: { ...current.record.body, name: 'Concurrent update' },
                },
                baseVersion: current.record.version,
              });
              expect(competing.ok).toBe(true);
            }
            return campaignRequest('PUT', JSON.parse(String(init.body)));
          }
          return campaignRequest('GET');
        }
        // A stored roster's repair limits come from its assigned copies.
        const assigned = `/api/campaigns/${encodeURIComponent(id)}/assigned-design`;
        if (url.startsWith(assigned)) {
          const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
            method: init?.method === 'POST' ? 'POST' : 'GET',
            query: {
              ...Object.fromEntries(
                new URLSearchParams(url.slice(assigned.length)),
              ),
              id,
            },
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
            headers: init?.headers as Record<string, string>,
          });
          await assignedDesignHandler(req, res);
          return json(res.statusCode, res._getJSONData());
        }
        return catalogFetch(input, init);
      });
      try {
        // The entry panel checkpoints the host session after campaign creation.
        const unitMaxStates = await resolveMissingUnitMaxStates(
          initial.record.body.rosterProjection?.units ?? [],
          {},
        );
        const seeded = await campaignRequest('PUT', {
          envelope: {
            ...initial.record,
            version: initial.record.version + 1,
            body: {
              ...initial.record.body,
              coopSession: session,
              unitMaxStates,
            },
          },
          baseVersion: initial.record.version,
        });
        expect(seeded.ok).toBe(true);
        expect(
          await useCampaignPersistenceStore.getState().loadCampaign(id),
        ).toBe(true);
        const loaded = store.getState().campaign;
        if (!loaded) throw new Error('client campaign not loaded');
        store.setState({ campaign: { ...loaded, coopSession: session } });
        const campaign = store.getState().campaign;
        if (!campaign) throw new Error('missing host campaign');
        const force = campaign.forces.get('force-host');
        const otherForce = campaign.forces.get('force-guest');
        if (!force || !otherForce) throw new Error('missing fixture forces');
        const input = {
          campaign,
          campaignKey: id,
          missionKey: missionId,
          matchId: fixture.entry.matchId,
          localChoice: 'deploy' as const,
          contributions: [
            {
              playerId: fixture.host.playerId,
              role: 'host' as const,
              participation: 'deploy' as const,
              force,
            },
            {
              playerId: fixture.guest.playerId,
              role: 'guest' as const,
              participation: 'deploy' as const,
              force: otherForce,
            },
          ],
          readinessProjection: {
            canLaunch: true,
          } as IMissionReadinessProjection,
          router: { push: jest.fn(async () => true) },
          store,
          setLaunchError: jest.fn(),
          setIsLaunching: jest.fn(),
          left: new AbortController().signal,
        };
        await Promise.all([
          launchMissionFromPage(input),
          launchMissionFromPage(input),
        ]);
        if (fault !== 'double click') {
          expect(input.router.push).not.toHaveBeenCalled();
          if (fault === 'checkpoint conflict')
            expect(input.setLaunchError).toHaveBeenLastCalledWith(
              expect.stringContaining('Resync and retry'),
            );
          if (!reloads) await launchMissionFromPage(input);
        }
        if (reloads) {
          // A reloaded page holds no attempt. The guest now stays back and the
          // campaign's rules changed since the battle started.
          const current = store.getState().campaign;
          if (!current) throw new Error('missing campaign after the fault');
          const changed = {
            ...current,
            options: { ...current.options, useEdge: false },
          };
          store.setState({ campaign: changed });
          const reloaded = {
            ...input,
            campaign: changed,
            store: { ...store },
            contributions: [
              input.contributions[0],
              {
                ...input.contributions[1],
                participation: 'command-hq' as const,
              },
            ],
          };
          await launchMissionFromPage(reloaded);
          if (
            fault === 'missing announcement, then a reload with changed picks'
          ) {
            expect(input.router.push).not.toHaveBeenCalled();
            await launchMissionFromPage(reloaded);
          }
        }
        expect(input.router.push).toHaveBeenCalledTimes(1);
        expect(linked).toHaveBeenCalledTimes(linkCalls);
        const announced = await fixture.entry.host
          .getEventLog()
          .getCampaignEvents(0);
        expect(
          announced.filter((event) => event.type === 'CampaignMissionLaunched'),
        ).toHaveLength(1);
        expect(ordinaryLaunch).not.toHaveBeenCalled();
        expect(remoteBodies).toHaveLength(
          fault === 'lost remote response' ? 2 : 1,
        );
        if (remoteBodies.length === 2)
          expect(remoteBodies[1]).toBe(remoteBodies[0]);
        const encounters = repository.getAllEncounters();
        expect(encounters).toHaveLength(1);
        expect(localResponseLost).toBe(dropsLinkReply);
        // A create that could not announce answered 500, so read the store.
        for (const match of await fixture.store.listMatches())
          if (match.coopMission) acceptedMatches.add(match.matchId);
        expect(acceptedMatches.size).toBe(1);
        expect(encounters[0].gameSessionId).toBe([...acceptedMatches][0]);
        expect(input.setLaunchError.mock.calls.flat().join(' ')).not.toContain(
          'Cannot reassign encounter session',
        );
        const cold = new Database(path.join(fixture.root, 'campaign.db'), {
          readonly: true,
        });
        try {
          const row = cold
            .prepare('SELECT payload FROM campaigns WHERE id = ?')
            .get(id) as { payload: string };
          const record = JSON.parse(row.payload) as SerializedCampaign;
          const mission = record.body.missions.find(
            ([key]) => key === missionId,
          )?.[1];
          expect(
            mission?.scenarioIds.filter(
              (candidate) => candidate === encounters[0].id,
            ),
          ).toEqual([encounters[0].id]);
          if (fault === 'checkpoint conflict')
            expect(record.body.name).toBe('Concurrent update');
        } finally {
          cold.close();
        }
        const hostCampaign = store.getState().campaign;
        if (!hostCampaign) throw new Error('missing saved campaign');
        // A new owner has no transient attempt: the durable link must suffice.
        await launchMissionFromPage({
          ...input,
          campaign: hostCampaign,
          store: { ...store },
        });
        expect(repository.getAllEncounters()).toHaveLength(1);
        expect(
          repository.getEncounterById(encounters[0].id)?.gameSessionId,
        ).toBe(encounters[0].gameSessionId);
        expect(linked).toHaveBeenCalledTimes(linkCalls);
        expect(ordinaryLaunch).not.toHaveBeenCalled();
        expect(remoteBodies).toHaveLength(
          fault === 'lost remote response' ? 2 : 1,
        );
        const guestWrites = checkpointBodies.length;
        const guest = {
          ...hostCampaign,
          coopSession: createGuestCoopSession(fixture.entry.matchId, 'ABC234'),
        };
        store.setState({ campaign: guest });
        const guestRouter = { push: jest.fn(async () => true) };
        await launchMissionFromPage({
          ...input,
          campaign: guest,
          router: guestRouter,
        });
        expect(guestRouter.push).toHaveBeenCalledWith(
          expect.stringContaining(encounters[0].id),
        );
        expect(checkpointBodies).toHaveLength(guestWrites);
        expect(linked).toHaveBeenCalledTimes(linkCalls);
        expect(ordinaryLaunch).not.toHaveBeenCalled();
      } finally {
        globalThis.fetch = catalogFetch;
        resetCampaignStore();
        useCampaignRosterStore.getState().reset();
        useCampaignPersistenceStore.getState().reset();
        jest.restoreAllMocks();
        resetEncounterService();
        resetEncounterRepository();
        await fixture.close();
      }
    },
    30_000,
  );
});
