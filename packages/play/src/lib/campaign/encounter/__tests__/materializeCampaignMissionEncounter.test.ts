import type { OwnedForceMaterializationResult } from '@/lib/campaign/encounter/campaignOwnedForceMaterialization';
import type { CampaignArtifactUseConsult } from '@/lib/interventions/GmCampaignArtifactUseGuard';
import type { IBattleCorrectionRecord } from '@/types/campaign/BattleCorrection';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRefitOrder } from '@/types/campaign/Refit';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { CampaignOwnedForceStaleError } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.ownedForces';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { loadStarMap } from '@/lib/starmap/starMap';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  disableDiagnosticCapture,
  enableDiagnosticCapture,
  getCapturedDiagnostics,
} from '@/utils/logger';

// The enemy is drawn from the faction tables, loaded with the star map.
beforeAll(loadStarMap);

type FetchCall = {
  readonly url: string;
  readonly init?: RequestInit;
};

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return (input as { readonly url?: string }).url ?? String(input);
}

function requestBody(call: FetchCall): unknown {
  return JSON.parse(String(call.init?.body ?? '{}')) as unknown;
}

function makeCampaign(
  scenarioIds: readonly string[] = [],
): Pick<ICampaign, 'id' | 'name' | 'currentDate' | 'missions'> {
  const mission = createContract({
    id: 'contract-1',
    name: 'Border Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    scenarioIds: [...scenarioIds],
    description: 'Raid across the border.',
  });
  return {
    id: 'campaign-1',
    name: 'Gray Dawn',
    currentDate: new Date('3025-06-15T00:00:00.000Z'),
    missions: new Map([[mission.id, mission]]),
  };
}

const PLAYER_UNIT_REFS = [
  'locust-lct-1v',
  'hunchback-hbk-4g',
  'marauder-mad-3r',
  'atlas-as7-d',
] as const;

const readyCatalog = readyCanonicalCatalog([...PLAYER_UNIT_REFS]);

function makeRoster(count = 1): readonly IRosterUnitProjection[] {
  return PLAYER_UNIT_REFS.slice(0, count).map((unitRef, index) => ({
    unitId: `wizard-unit-${index + 1}`,
    unitName: `Wizard Unit ${index + 1}`,
    chassisVariant: `Variant ${index + 1}`,
    pilotId: `pilot-${index + 1}`,
    unitRef,
    readiness: 'Ready',
  }));
}

function makeRosterWithoutUnitRef(): readonly IRosterUnitProjection[] {
  return [
    {
      unitId: 'wizard-legacy-1',
      unitName: 'Legacy Placeholder',
      chassisVariant: 'Placeholder',
      pilotId: 'pilot-legacy',
      readiness: 'Ready',
    },
  ];
}

function makeDestroyedRoster(): readonly IRosterUnitProjection[] {
  return [
    {
      unitId: 'unit-destroyed',
      unitName: 'Destroyed Mech',
      chassisVariant: 'LCT-1V',
      pilotId: 'pilot-destroyed',
      unitRef: 'locust-lct-1v',
      readiness: 'Destroyed',
    },
  ];
}

function makeForceAssignments(forceCount: number): readonly { id: string }[] {
  return Array.from({ length: 12 }, (_, index) => ({
    id: `assignment-${forceCount}-${index + 1}`,
  }));
}

function makeMaterializationFetch(
  calls: FetchCall[],
  encounterId = 'enc-organic',
  // Too weak for any design, so the enemy is one unit whatever the draw.
  totalBV = 1,
): typeof fetch {
  let forceCount = 0;
  return jest.fn(async (input, init) => {
    const call = { url: requestUrl(input), init };
    calls.push(call);
    if (call.url === '/api/forces' && init?.method === 'POST') {
      forceCount += 1;
      return jsonResponse(
        {
          success: true,
          id: `force-${forceCount}`,
          force: {
            id: `force-${forceCount}`,
            assignments: makeForceAssignments(forceCount),
          },
        },
        201,
      );
    }
    if (call.url.startsWith('/api/forces/assignments/')) {
      return jsonResponse({ success: true });
    }
    if (call.url === '/api/forces/force-1')
      return jsonResponse({ force: { stats: { totalBV } } });
    if (call.url === '/api/encounters' && init?.method === 'POST') {
      return jsonResponse(
        {
          success: true,
          id: encounterId,
          encounter: { id: encounterId },
        },
        201,
      );
    }
    if (call.url === `/api/encounters/${encounterId}`) {
      return jsonResponse({ success: true });
    }
    if (
      call.url === `/api/encounters/${encounterId}/player-force` ||
      call.url === `/api/encounters/${encounterId}/opponent-force`
    ) {
      return jsonResponse({ success: true });
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${call.url}`);
  }) as unknown as typeof fetch;
}

function assignmentBodies(calls: readonly FetchCall[]): readonly unknown[] {
  return calls
    .filter((call) => call.url.startsWith('/api/forces/assignments/'))
    .map(requestBody);
}

describe('materializeCampaignMissionEncounter', () => {
  it('refuses a cached Ready unit with destroyed structure before creating artifacts', async () => {
    const roster = makeRoster();
    const unit = roster[0];
    const fetchImpl = makeMaterializationFetch([]);
    const state = createInitialCombatState({
      unitId: unit.unitId,
      armorPerLocation: { CT: 30 },
      structurePerLocation: { CT: 0 },
    });
    await expect(
      materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: roster,
        catalog: readyCatalog,
        fetchImpl,
        readinessContext: {
          campaign: { unitCombatStates: { [unit.unitId]: state } },
          pilots: [
            {
              pilotId: unit.pilotId ?? '',
              pilotName: 'Ari',
              status: CampaignPilotStatus.Active,
            },
          ],
        },
      }),
    ).rejects.toThrow('Unit is destroyed and cannot deploy.');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    enableDiagnosticCapture();
  });

  afterEach(() => {
    disableDiagnosticCapture(true);
  });

  it('refuses a unit with a broken cockpit and says why', async () => {
    const roster = makeRoster();
    const unit = roster[0];
    const fetchImpl = makeMaterializationFetch([]);
    const state = {
      ...createInitialCombatState({
        unitId: unit.unitId,
        armorPerLocation: { center_torso: 30 },
        structurePerLocation: { center_torso: 20, head: 3 },
      }),
      destroyedComponents: [
        {
          location: 'head',
          slot: 2,
          componentType: 'cockpit',
          name: 'Cockpit',
          destroyedAt: 'match-1',
        },
      ],
    };
    await expect(
      materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: roster,
        catalog: readyCatalog,
        fetchImpl,
        readinessContext: {
          campaign: { unitCombatStates: { [unit.unitId]: state } },
          pilots: [
            {
              pilotId: unit.pilotId ?? '',
              pilotName: 'Ari',
              status: CampaignPilotStatus.Active,
            },
          ],
        },
      }),
    ).rejects.toThrow(
      "The cockpit is broken. Repair it before this 'Mech goes out.",
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('plays a campaign without quirks in the mission a player launches', async () => {
    const calls: FetchCall[] = [];
    await materializeCampaignMissionEncounter({
      campaign: {
        ...makeCampaign(),
        options: { playWithoutQuirks: true } as ICampaign['options'],
      },
      missionId: 'contract-1',
      rosterUnits: makeRoster(),
      catalog: readyCatalog,
      fetchImpl: makeMaterializationFetch(calls),
    });
    const patch = calls.find((call) => call.init?.method === 'PATCH')!;
    expect(requestBody(patch)).toMatchObject({
      optionalRules: ['quirks_off'],
    });
  });

  it.each([
    ['turns quirks off in', { playWithoutQuirks: true }, [], ['quirks_off']],
    ['turns quirks back on in', {}, ['quirks_off'], []],
    ['turns Edge off in', { useEdge: false }, [], ['edge_off']],
    ['turns Edge back on in', { useEdge: true }, ['edge_off'], []],
    [
      'caps ammunition explosions in',
      { cappedAmmoExplosions: true },
      ['forced_withdrawal'],
      ['forced_withdrawal', 'capped_ammo_explosions'],
    ],
    [
      'plays the other Core rules in',
      {
        coreLegDamage: true,
        coreImmobileCharge: true,
        coreSeatbelt: true,
        coreWater: true,
        coreArtillery: true,
        coreStandingUp: true,
        coreLegRolls: true,
        coreLeglessImmobile: true,
        coreBreachedLeg: true,
        coreStrikeProne: true,
        coreLargeInMelee: true,
        coreShieldBlows: true,
        coreJamClearing: true,
        coreAutocannonHits: true,
        coreFlamers: true,
        coreAntiMissile: true,
        coreC3UnderEcm: true,
        coreProbeSmoke: true,
        coreProbeEcm: true,
        coreConsciousness: true,
        walkBackwardsLevels: true,
        tacopsSprint: true,
      },
      [],
      [
        'core_leg_damage',
        'core_immobile_charge',
        'core_seatbelt',
        'core_water',
        'core_artillery',
        'core_standing_up',
        'core_leg_rolls',
        'core_legless_immobile',
        'core_breached_leg',
        'core_strike_prone',
        'core_large_in_melee',
        'core_shield_blows',
        'core_jam_clearing',
        'core_autocannon_hits',
        'core_flamers',
        'core_anti_missile',
        'core_c3_under_ecm',
        'core_probe_smoke',
        'core_probe_ecm',
        'core_consciousness',
        'tacops_walk_backwards',
        'tacops_sprint',
      ],
    ],
    [
      'gives Narc pods their to-hit bonus in',
      { narcImprovesToHit: true },
      ['capped_ammo_explosions'],
      ['narc_to_hit'],
    ],
    [
      'turns called shots on for',
      { calledShots: true },
      [],
      ['tacops_called_shots'],
    ],
    [
      'groups ATM hits by six in',
      { atmGroupsOfSix: true },
      [],
      ['atm_groups_of_six'],
    ],
    [
      'lets a prone unit fire with one arm in',
      { proneFireWithOneArm: true },
      [],
      ['prone_fire_one_arm'],
    ],
    [
      'counts ECM at the two ends in',
      { ecmLineEndsOnly: true },
      [],
      ['ecm_line_ends_only'],
    ],
  ])(
    '%s an encounter the mission already has',
    async (_, options, held, wanted) => {
      const calls: FetchCall[] = [];
      const fetchImpl = jest.fn(async (input, init) => {
        calls.push({ url: requestUrl(input), init });
        return requestUrl(input).endsWith('/validate')
          ? jsonResponse({
              validation: { valid: true, errors: [], warnings: [] },
            })
          : jsonResponse({
              success: true,
              encounter: { id: 'enc-1', optionalRules: held },
            });
      }) as unknown as typeof fetch;
      const result = await materializeCampaignMissionEncounter({
        campaign: {
          ...makeCampaign(['enc-1']),
          options: options as ICampaign['options'],
        },
        missionId: 'contract-1',
        rosterUnits: makeRoster(),
        catalog: readyCatalog,
        fetchImpl,
      });
      expect(result).toMatchObject({ encounterId: 'enc-1', reused: true });
      const patch = calls.find((call) => call.init?.method === 'PATCH')!;
      expect(requestBody(patch)).toEqual({ optionalRules: wanted });
    },
  );

  it('makes a new encounter against other units once the last one was fought', async () => {
    const opponents = async (
      fought: readonly string[],
      lost: readonly string[] = [],
    ) => {
      const calls: FetchCall[] = [];
      const make = makeMaterializationFetch(calls, 'enc-next', 5000);
      const fetchImpl = jest.fn(async (input, init) =>
        requestUrl(input) === '/api/encounters/enc-1'
          ? jsonResponse({ encounter: { id: 'enc-1', gameSessionId: 'm1' } })
          : make(input, init),
      ) as unknown as typeof fetch;
      const campaign = makeCampaign(
        fought.length + lost.length > 0 ? ['enc-1'] : [],
      );
      const contract = campaign.missions.get('contract-1');
      const result = await materializeCampaignMissionEncounter({
        campaign: {
          ...campaign,
          battleCorrections: [
            { lost: { battleIds: lost } } as unknown as IBattleCorrectionRecord,
          ],
          missions: new Map([
            [
              'contract-1',
              {
                ...contract!,
                lifecycleRulesVersion: 2,
                lifecycle: {
                  termDays: 90,
                  results: fought.map((matchId) => ({
                    matchId,
                    appliedOn: '3025-01-05T12:00:00.000Z',
                    result: 'victory' as const,
                  })),
                  installments: { paidThrough: 0, creditedCents: 0 },
                },
              },
            ],
          ]),
        },
        missionId: 'contract-1',
        rosterUnits: makeRoster(4),
        catalog: readyCatalog,
        fetchImpl,
      });
      expect(result).toMatchObject({ encounterId: 'enc-next', reused: false });
      return assignmentBodies(calls).slice(4);
    };
    const first = await opponents([]);
    expect(first.length).toBeGreaterThan(1);
    expect(await opponents(['m1'])).not.toEqual(first);
    // A battle that a correction took off the campaign is over as well.
    await opponents([], ['m1']);
  });

  it('reuses an existing mission scenario encounter when it still exists', async () => {
    const calls: FetchCall[] = [];
    const fetchImpl = jest.fn(async (input, init) => {
      const call = { url: requestUrl(input), init };
      calls.push(call);
      if (call.url === '/api/encounters/enc-existing') {
        return jsonResponse({ encounter: { id: 'enc-existing' } });
      }
      if (call.url === '/api/encounters/enc-existing/validate') {
        return jsonResponse({
          validation: { valid: true, errors: [], warnings: [] },
        });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${call.url}`);
    }) as unknown as typeof fetch;

    const result = await materializeCampaignMissionEncounter({
      campaign: makeCampaign(['enc-existing']),
      missionId: 'contract-1',
      rosterUnits: makeRoster(),
      catalog: readyCatalog,
      fetchImpl,
    });

    expect(result).toEqual({
      encounterId: 'enc-existing',
      reused: true,
      missionScenarioIds: ['enc-existing'],
    });
    expect(calls.map((call) => call.url)).toEqual([
      '/api/encounters/enc-existing',
      '/api/encounters/enc-existing/validate',
      // Read again for the units it fields and the campaign's quirk setting.
      '/api/encounters/enc-existing',
      '/api/encounters/enc-existing',
    ]);
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: 'campaign-encounter-materializer',
          event: 'campaign_mission_encounter_reused',
          level: 'info',
          entityIds: expect.objectContaining({
            campaignId: 'campaign-1',
            missionId: 'contract-1',
            encounterId: 'enc-existing',
          }),
        }),
        expect.objectContaining({
          service: 'command-screen',
          event: 'command_commit_succeeded',
          metadata: expect.objectContaining({
            domain: 'mission-readiness',
            commandId: 'mission-readiness.launch.campaign-1.contract-1',
            persistenceRef: 'encounter:enc-existing',
            userVisibleStateChanged: true,
          }),
        }),
      ]),
    );
  });

  it('materializes a new encounter when an existing scenario is not launch-ready', async () => {
    const calls: FetchCall[] = [];
    const materializeFetch = makeMaterializationFetch(calls, 'enc-replacement');
    const fetchImpl = jest.fn(async (input, init) => {
      const call = { url: requestUrl(input), init };
      if (call.url === '/api/encounters/enc-existing') {
        calls.push(call);
        return jsonResponse({ encounter: { id: 'enc-existing' } });
      }
      if (call.url === '/api/encounters/enc-existing/validate') {
        calls.push(call);
        return jsonResponse({
          validation: {
            valid: false,
            errors: ['Player force must be selected'],
            warnings: [],
          },
        });
      }
      return materializeFetch(input, init);
    }) as unknown as typeof fetch;

    const result = await materializeCampaignMissionEncounter({
      campaign: makeCampaign(['enc-existing']),
      missionId: 'contract-1',
      rosterUnits: makeRoster(),
      catalog: readyCatalog,
      fetchImpl,
    });

    expect(result).toEqual({
      encounterId: 'enc-replacement',
      reused: false,
      missionScenarioIds: ['enc-replacement', 'enc-existing'],
    });
    expect(calls.slice(0, 2).map((call) => call.url)).toEqual([
      '/api/encounters/enc-existing',
      '/api/encounters/enc-existing/validate',
    ]);
    expect(
      calls.map((call) => `${call.init?.method ?? 'GET'} ${call.url}`),
    ).toEqual(expect.arrayContaining(['POST /api/encounters']));
  });

  it.each([
    ['still names the old design', 'locust-lct-1v', false],
    ['already names the new design', 'custom-refit', true],
  ])(
    'after a refit, an encounter whose force %s',
    async (_label, fieldedRef, reused) => {
      const unit = {
        ...makeRoster()[0],
        unitRef: 'custom-refit',
        unitSource: 'custom' as const,
        sourceVersion: 1,
      };
      const materializeFetch = makeMaterializationFetch([], 'enc-fresh');
      const fetchImpl = jest.fn(async (input, init) => {
        const url = requestUrl(input);
        if (url === '/api/encounters/enc-existing')
          return jsonResponse({
            encounter: { id: url, playerForce: { forceId: 'force-old' } },
          });
        if (url === '/api/encounters/enc-existing/validate')
          return jsonResponse({
            validation: { valid: true, errors: [], warnings: [] },
          });
        if (url === '/api/forces/force-old')
          return jsonResponse({
            force: {
              assignments: [{ rosterUnitId: unit.unitId, unitId: fieldedRef }],
            },
          });
        return materializeFetch(input, init);
      }) as unknown as typeof fetch;

      const result = await materializeCampaignMissionEncounter({
        campaign: {
          ...makeCampaign(['enc-existing']),
          refitOrders: [
            { unitId: unit.unitId, status: 'completed' } as IRefitOrder,
          ],
        },
        missionId: 'contract-1',
        rosterUnits: [unit],
        catalog: readyCanonicalCatalog([], ['custom-refit']),
        fetchImpl,
      });
      expect(result).toMatchObject({
        encounterId: reused ? 'enc-existing' : 'enc-fresh',
        reused,
      });
    },
  );

  it.each([
    ['missing arrays', { valid: false }],
    ['non-string errors', { valid: true, errors: [42], warnings: [] }],
    [
      'inconsistent valid result',
      {
        valid: true,
        errors: ['Player force must be selected'],
        warnings: [],
      },
    ],
  ])('fails closed when validation has %s', async (_label, validation) => {
    const calls: FetchCall[] = [];
    const fetchImpl = jest.fn(async (input, init) => {
      const call = { url: requestUrl(input), init };
      calls.push(call);
      if (call.url === '/api/encounters/enc-existing') {
        return jsonResponse({ encounter: { id: 'enc-existing' } });
      }
      if (call.url === '/api/encounters/enc-existing/validate') {
        return jsonResponse({ validation });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${call.url}`);
    }) as unknown as typeof fetch;

    await expect(
      materializeCampaignMissionEncounter({
        campaign: makeCampaign(['enc-existing']),
        missionId: 'contract-1',
        rosterUnits: makeRoster(),
        catalog: readyCatalog,
        fetchImpl,
      }),
    ).rejects.toThrow('Failed to validate existing encounter');
    expect(calls.map((call) => call.url)).toEqual([
      '/api/encounters/enc-existing',
      '/api/encounters/enc-existing/validate',
    ]);
  });

  it('creates assigned forces and a configured encounter for an organic mission', async () => {
    const calls: FetchCall[] = [];
    const fetchImpl = makeMaterializationFetch(calls);

    const result = await materializeCampaignMissionEncounter({
      campaign: makeCampaign(),
      missionId: 'contract-1',
      rosterUnits: makeRoster(4),
      catalog: readyCatalog,
      fetchImpl,
    });

    expect(result).toEqual({
      encounterId: 'enc-organic',
      reused: false,
      missionScenarioIds: ['enc-organic'],
    });
    expect(
      calls.map((call) => `${call.init?.method ?? 'GET'} ${call.url}`),
    ).toEqual([
      'POST /api/forces',
      'PUT /api/forces/assignments/assignment-1-1',
      'PUT /api/forces/assignments/assignment-1-2',
      'PUT /api/forces/assignments/assignment-1-3',
      'PUT /api/forces/assignments/assignment-1-4',
      'GET /api/forces/force-1',
      'POST /api/forces',
      'PUT /api/forces/assignments/assignment-2-1',
      'POST /api/encounters',
      'PATCH /api/encounters/enc-organic',
      'PUT /api/encounters/enc-organic/player-force',
      'PUT /api/encounters/enc-organic/opponent-force',
    ]);
    expect(assignmentBodies(calls).slice(0, 4)).toEqual([
      {
        unitId: 'locust-lct-1v',
        pilotId: 'pilot-1',
        campaignId: 'campaign-1',
        rosterUnitId: 'wizard-unit-1',
      },
      {
        unitId: 'hunchback-hbk-4g',
        pilotId: 'pilot-2',
        campaignId: 'campaign-1',
        rosterUnitId: 'wizard-unit-2',
      },
      {
        unitId: 'marauder-mad-3r',
        pilotId: 'pilot-3',
        campaignId: 'campaign-1',
        rosterUnitId: 'wizard-unit-3',
      },
      {
        unitId: 'atlas-as7-d',
        pilotId: 'pilot-4',
        campaignId: 'campaign-1',
        rosterUnitId: 'wizard-unit-4',
      },
    ]);
    expect(requestBody(calls.at(-2)!)).toEqual({ forceId: 'force-1' });
    expect(requestBody(calls.at(-1)!)).toEqual({ forceId: 'force-2' });
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: 'campaign-encounter-materializer',
          event: 'campaign_mission_encounter_materialized',
          level: 'info',
          entityIds: expect.objectContaining({
            campaignId: 'campaign-1',
            missionId: 'contract-1',
            encounterId: 'enc-organic',
            playerForceId: 'force-1',
            opponentForceId: 'force-2',
          }),
          metadata: expect.objectContaining({
            rosterUnitCount: 4,
            missionScenarioIds: ['enc-organic'],
          }),
        }),
        expect.objectContaining({
          service: 'command-screen',
          event: 'command_commit_succeeded',
          metadata: expect.objectContaining({
            domain: 'mission-readiness',
            commandId: 'mission-readiness.launch.campaign-1.contract-1',
            ledgerRef: 'mission:contract-1:encounter:enc-organic',
            persistenceRef: 'encounter:enc-organic',
            userVisibleStateChanged: true,
          }),
        }),
      ]),
    );
  });

  it('draws an opponent force without pilots, as strong as the player', async () => {
    const calls: FetchCall[] = [];

    await materializeCampaignMissionEncounter({
      campaign: makeCampaign(),
      missionId: 'contract-1',
      rosterUnits: makeRoster(4),
      catalog: readyCatalog,
      fetchImpl: makeMaterializationFetch(calls, 'enc-organic', 5000),
    });

    const opponentBodies = assignmentBodies(calls).slice(4);
    expect(opponentBodies.length).toBeGreaterThan(1);
    expect(
      opponentBodies.every(
        (body) =>
          typeof body === 'object' &&
          body !== null &&
          'unitId' in body &&
          !('pilotId' in body),
      ),
    ).toBe(true);
  });

  it('selects the same deterministic opponent units for the same campaign mission seed', async () => {
    const firstCalls: FetchCall[] = [];
    const secondCalls: FetchCall[] = [];

    await materializeCampaignMissionEncounter({
      campaign: makeCampaign(),
      missionId: 'contract-1',
      rosterUnits: makeRoster(4),
      catalog: readyCatalog,
      fetchImpl: makeMaterializationFetch(firstCalls, 'enc-first', 5000),
    });
    await materializeCampaignMissionEncounter({
      campaign: makeCampaign(),
      missionId: 'contract-1',
      rosterUnits: makeRoster(4),
      catalog: readyCatalog,
      fetchImpl: makeMaterializationFetch(secondCalls, 'enc-second', 5000),
    });

    expect(assignmentBodies(firstCalls).slice(4)).toEqual(
      assignmentBodies(secondCalls).slice(4),
    );
  });

  it('captures a diagnostic failure when an API call rejects the launch', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ success: false, error: 'Force creation rejected' }, 400),
    ) as unknown as typeof fetch;

    await expect(
      materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: makeRoster(),
        catalog: readyCatalog,
        fetchImpl,
      }),
    ).rejects.toThrow('Force creation rejected');

    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: 'campaign-encounter-materializer',
          event: 'campaign_mission_encounter_failed',
          level: 'error',
          entityIds: expect.objectContaining({
            campaignId: 'campaign-1',
            missionId: 'contract-1',
          }),
          metadata: expect.objectContaining({
            rosterUnitCount: 1,
          }),
          error: expect.objectContaining({
            message: 'Force creation rejected',
          }),
        }),
        expect.objectContaining({
          service: 'command-screen',
          event: 'command_commit_rejected',
          level: 'error',
          metadata: expect.objectContaining({
            domain: 'mission-readiness',
            reasonCodes: ['campaign-mission-encounter-failed'],
            userVisibleStateChanged: false,
          }),
        }),
      ]),
    );
  });

  it('rejects empty or blocked launch rosters before stock force assignment', async () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;

    await expect(
      materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: [],
        fetchImpl,
      }),
    ).rejects.toThrow('refusing stock fallback');
    await expect(
      materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: makeDestroyedRoster(),
        catalog: readyCatalog,
        fetchImpl,
      }),
    ).rejects.toThrow('resolve readiness before materialization');

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: 'campaign-encounter-materializer',
          event: 'campaign_mission_encounter_failed',
          level: 'error',
          metadata: expect.objectContaining({
            rosterUnitCount: 0,
          }),
        }),
        expect.objectContaining({
          service: 'campaign-encounter-materializer',
          event: 'campaign_mission_encounter_failed',
          level: 'error',
          metadata: expect.objectContaining({
            rosterUnitCount: 1,
          }),
        }),
        expect.objectContaining({
          service: 'command-screen',
          event: 'command_malformed_payload_rejected',
          metadata: expect.objectContaining({
            payloadKind: 'mission-launch-roster',
            reasonCodes: ['empty-roster'],
            userVisibleStateChanged: false,
          }),
        }),
        expect.objectContaining({
          service: 'command-screen',
          event: 'command_invalid_action_rejected',
          metadata: expect.objectContaining({
            reasonCodes: ['destroyed-roster'],
            userVisibleStateChanged: false,
          }),
        }),
      ]),
    );
  });

  it('rejects selected roster units with no canonical unitRef before any API call', async () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;

    await expect(
      materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: makeRosterWithoutUnitRef(),
        catalog: readyCatalog,
        fetchImpl,
      }),
    ).rejects.toThrow(
      'Legacy Placeholder has no canonical record; recreate the campaign or edit the unit in Mech Bay before launch.',
    );

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  describe('authoritative owned forces (umbrella 10.3)', () => {
    const ACTIVE_HEAD = {
      branchId: 'root',
      revision: 7,
      effectiveGeneration: 1,
    } as const;

    /** A refusal shaped exactly as `materializeOwnedPlayerForces` returns it. */
    function staleOwnedForces(
      code: 'STALE_REVISION' | 'STALE_OWNERSHIP',
      reason: string,
    ): OwnedForceMaterializationResult {
      return {
        kind: 'refused',
        code,
        reason,
        activeHead: ACTIVE_HEAD,
        resyncAction: EXPECTED_HEAD_RESYNC_ACTION,
      };
    }

    function ownedSlot(
      slot: 1 | 2,
      forceId: string,
      unitRefs: readonly string[],
    ) {
      return {
        slot,
        forceId,
        ownerParticipantId: `campaign-player-slot:${slot}`,
        units: unitRefs.map((unitRef, index) => ({
          reference: {
            unitId: `${forceId}-unit-${index + 1}`,
            unitRef,
            unitSource: 'canonical' as const,
            designation: `Slot ${slot} Unit ${index + 1}`,
            adoptedAt: '3025-07-04T00:00:00.000Z',
          },
          pilotRef: `pilot-${slot}-${index + 1}`,
        })),
      };
    }

    it('refuses a launch against a stale revision before creating anything', async () => {
      const calls: FetchCall[] = [];
      const fetchImpl = makeMaterializationFetch(calls);

      await expect(
        materializeCampaignMissionEncounter({
          campaign: makeCampaign(),
          missionId: 'contract-1',
          rosterUnits: makeRoster(2),
          catalog: readyCatalog,
          fetchImpl,
          ownedForces: staleOwnedForces(
            'STALE_REVISION',
            'launch head is stale (STALE_REVISION)',
          ),
        }),
      ).rejects.toThrow(/STALE_REVISION/);

      // The gate is the ordering, not the message: a refusal that let the
      // encounter exist first would be a report rather than a gate.
      expect(calls).toHaveLength(0);
    });

    it('names the current head and the recovery action on the refusal', async () => {
      const fetchImpl = makeMaterializationFetch([]);

      const error = await materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: makeRoster(2),
        catalog: readyCatalog,
        fetchImpl,
        ownedForces: staleOwnedForces(
          'STALE_OWNERSHIP',
          'force force-a is held by pid_other for mission contract-1',
        ),
      }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(CampaignOwnedForceStaleError);
      const stale = error as CampaignOwnedForceStaleError;
      expect(stale.code).toBe('STALE_OWNERSHIP');
      expect(stale.activeHead).toEqual(ACTIVE_HEAD);
      expect(stale.resyncAction).toBe(EXPECTED_HEAD_RESYNC_ACTION);
    });

    it('fields both tactical slots on one player side, in slot order', async () => {
      const calls: FetchCall[] = [];
      const fetchImpl = makeMaterializationFetch(calls);

      const result = await materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: makeRoster(2),
        catalog: readyCatalog,
        fetchImpl,
        ownedForces: {
          kind: 'materialized',
          head: ACTIVE_HEAD,
          slots: [
            ownedSlot(1, 'force-alpha', ['locust-lct-1v', 'hunchback-hbk-4g']),
            ownedSlot(2, 'force-bravo', ['marauder-mad-3r']),
          ],
        },
      });

      expect(result.encounterId).toBe('enc-organic');
      // Slot 1's units precede slot 2's, and slot 2's unit is present at
      // all - materializing the player side from slot 1's ownership alone
      // would drop the second player from their own mission.
      const playerAssignments = assignmentBodies(calls).slice(0, 3);
      expect(playerAssignments).toEqual([
        {
          unitId: 'locust-lct-1v',
          pilotId: 'pilot-1-1',
          campaignId: 'campaign-1',
          rosterUnitId: 'force-alpha-unit-1',
        },
        {
          unitId: 'hunchback-hbk-4g',
          pilotId: 'pilot-1-2',
          campaignId: 'campaign-1',
          rosterUnitId: 'force-alpha-unit-2',
        },
        {
          unitId: 'marauder-mad-3r',
          pilotId: 'pilot-2-1',
          campaignId: 'campaign-1',
          rosterUnitId: 'force-bravo-unit-1',
        },
      ]);
    });

    it('measures the OpFor against the force both slots field', async () => {
      const calls: FetchCall[] = [];
      const fetchImpl = makeMaterializationFetch(calls);

      await materializeCampaignMissionEncounter({
        campaign: makeCampaign(),
        missionId: 'contract-1',
        rosterUnits: makeRoster(1),
        catalog: readyCatalog,
        fetchImpl,
        ownedForces: {
          kind: 'materialized',
          head: ACTIVE_HEAD,
          slots: [
            ownedSlot(1, 'force-alpha', ['locust-lct-1v', 'hunchback-hbk-4g']),
            ownedSlot(2, 'force-bravo', ['marauder-mad-3r']),
          ],
        },
      });

      // The Battle Value is read once all three units are in the force; the
      // caller's `rosterUnits` (length 1 here) would field a lopsided battle.
      expect(calls.slice(1, 5).map((call) => call.url)).toEqual([
        '/api/forces/assignments/assignment-1-1',
        '/api/forces/assignments/assignment-1-2',
        '/api/forces/assignments/assignment-1-3',
        '/api/forces/force-1',
      ]);
    });
  });

  describe('invalidated campaign artifacts (16.4-b)', () => {
    const SCN = 'scn-contract-1-3025-06-15-force-alpha';
    const ENC = 'enc-scn-contract-1-3025-06-15-force-alpha';
    const REFUSAL = {
      kind: 'invalidated-artifact' as const,
      artifactKind: 'scenario' as const,
      artifactId: SCN,
      branchId: 'cand-use-1',
      revision: 3,
    };

    function refuse(
      kind: 'scenario' | 'encounter',
      id: string,
    ): CampaignArtifactUseConsult {
      return (artifact) =>
        artifact.artifactKind === kind && artifact.artifactId === id
          ? {
              kind: 'invalidated-artifact',
              artifactKind: kind,
              artifactId: id,
              branchId: 'cand-use-1',
              revision: 3,
            }
          : null;
    }

    it('launching an invalidated scenario draft appends nothing and answers invalidated-artifact', async () => {
      const calls: FetchCall[] = [];
      const result = await materializeCampaignMissionEncounter({
        campaign: makeCampaign([SCN]),
        missionId: 'contract-1',
        rosterUnits: makeRoster(),
        catalog: readyCatalog,
        fetchImpl: makeMaterializationFetch(calls),
        consultArtifactUse: refuse('scenario', SCN),
      });
      expect(result).toStrictEqual(REFUSAL);
      expect(calls).toHaveLength(0);
    });

    it('materializing an invalidated encounter appends nothing and answers invalidated-artifact', async () => {
      const calls: FetchCall[] = [];
      const result = await materializeCampaignMissionEncounter({
        campaign: makeCampaign([ENC]),
        missionId: 'contract-1',
        rosterUnits: makeRoster(),
        catalog: readyCatalog,
        fetchImpl: makeMaterializationFetch(calls),
        consultArtifactUse: refuse('encounter', ENC),
      });
      expect(result).toStrictEqual({
        kind: 'invalidated-artifact',
        artifactKind: 'encounter',
        artifactId: ENC,
        branchId: 'cand-use-1',
        revision: 3,
      });
      expect(calls).toHaveLength(0);
    });

    it('a valid scenario id still launches', async () => {
      const calls: FetchCall[] = [];
      // The mission's scenario exists but is not launch-ready, so the door
      // materializes a replacement: a consult answering null must leave that
      // path untouched.
      const materializeFetch = makeMaterializationFetch(calls, 'enc-organic');
      const fetchImpl = jest.fn(async (input, init) => {
        const call = { url: requestUrl(input), init };
        if (call.url === `/api/encounters/${SCN}`) {
          calls.push(call);
          return jsonResponse({ encounter: { id: SCN } });
        }
        if (call.url === `/api/encounters/${SCN}/validate`) {
          calls.push(call);
          return jsonResponse({
            validation: {
              valid: false,
              errors: ['Player force must be selected'],
              warnings: [],
            },
          });
        }
        return materializeFetch(input, init);
      }) as unknown as typeof fetch;
      const result = await materializeCampaignMissionEncounter({
        campaign: makeCampaign([SCN]),
        missionId: 'contract-1',
        rosterUnits: makeRoster(),
        catalog: readyCatalog,
        fetchImpl,
        consultArtifactUse: () => null,
      });
      expect(result).toEqual({
        encounterId: 'enc-organic',
        reused: false,
        missionScenarioIds: ['enc-organic', SCN],
      });
      expect(calls.length).toBeGreaterThan(0);
    });

    it('a valid encounter id still materializes', async () => {
      const calls: FetchCall[] = [];
      const fetchImpl = jest.fn(async (input, init) => {
        const call = { url: requestUrl(input), init };
        calls.push(call);
        if (call.url === `/api/encounters/${ENC}`) {
          return jsonResponse({ encounter: { id: ENC } });
        }
        if (call.url === `/api/encounters/${ENC}/validate`) {
          return jsonResponse({
            validation: { valid: true, errors: [], warnings: [] },
          });
        }
        throw new Error(
          `Unexpected fetch: ${init?.method ?? 'GET'} ${call.url}`,
        );
      }) as unknown as typeof fetch;
      const result = await materializeCampaignMissionEncounter({
        campaign: makeCampaign([ENC]),
        missionId: 'contract-1',
        rosterUnits: makeRoster(),
        catalog: readyCatalog,
        fetchImpl,
        consultArtifactUse: () => null,
      });
      expect(result).toEqual({
        encounterId: ENC,
        reused: true,
        missionScenarioIds: [ENC],
      });
      expect(calls.length).toBeGreaterThan(0);
    });
  });
});
