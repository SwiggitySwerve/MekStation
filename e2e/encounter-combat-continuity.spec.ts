/**
 * Strict encounter -> combat -> campaign continuity proof.
 *
 * This supplements the broader encounter smoke tests with a non-optional path:
 * seeded and authored campaign missions launch through the real pre-battle UI,
 * queue campaign outcomes from auto-resolve, interactive 1v1, Custom-template
 * map authoring, and multi-unit interactive play, and apply those outcomes
 * from the post-battle review screen.
 *
 * @tags @campaign @encounter @combat @smoke
 */

import { expect, test, type Page } from '@playwright/test';

import {
  createMinimalCampaign,
  saveCampaignInContext,
} from './fixtures/campaign';
import {
  createEncounterWithForces,
  type ScenarioTemplateType,
} from './fixtures/encounter';
import { assignPilotAndUnit, createTestLance } from './fixtures/force';
import { createRegularPilot } from './fixtures/pilot';
import { makeAdvanceFixturePhase } from './helpers/advanceFixturePhase';
import { battlePhase, concedeLocalBattle } from './helpers/sharedBattle';

const PLAYER_UNIT_ID = 'atlas-as7-d';
const OPPONENT_UNIT_ID = 'marauder-mad-3r';
const PLAYER_MULTI_UNIT_IDS = [PLAYER_UNIT_ID, 'locust-lct-1v'] as const;
const OPPONENT_MULTI_UNIT_IDS = [OPPONENT_UNIT_ID, 'warhammer-whm-6r'] as const;

interface AssignmentSlot {
  readonly id: string;
}

interface ContinuityProof {
  readonly sessionId: string | null;
  readonly config: {
    readonly campaignId?: string | null;
    readonly contractId?: string | null;
    readonly scenarioId?: string | null;
    readonly encounterId?: string | null;
    readonly mapRadius?: number;
    readonly turnLimit?: number;
    readonly victoryConditions?: readonly string[];
    readonly optionalRules?: readonly string[];
  } | null;
  /** The rough hexes of the recorded opening, named as the preview does. */
  readonly roughHexes: readonly string[];
  readonly pendingBattleOutcomes: readonly {
    readonly matchId: string;
    readonly contractId: string;
    readonly scenarioId: string;
  }[];
  readonly processedBattleIds: readonly string[];
}

interface CampaignEncounterContext {
  readonly campaignId: string;
  readonly missionId: string;
  readonly encounterId: string;
  readonly encounterName: string;
}

interface CampaignEncounterOptions {
  readonly playerUnitIds?: readonly string[];
  readonly opponentUnitIds?: readonly string[];
  readonly template?: ScenarioTemplateType;
}

interface AttackResolutionProof {
  readonly sessionId: string;
  readonly phaseBefore: string;
  readonly phaseAfter: string;
  readonly status: string;
  readonly winner: string | null;
  readonly reason: string | null;
  readonly weaponIds: readonly string[];
  readonly attackCycles: number;
  readonly eventTypes: readonly string[];
  readonly destroyedOpponent: boolean;
  readonly opponentUnits: readonly {
    readonly id: string;
    readonly destroyed: boolean;
    readonly hasRetreated: boolean;
    readonly hasEjected: boolean;
    readonly side: string | null;
  }[];
}

interface LaunchedRosterProof {
  readonly sessionId: string;
  readonly unitIds: readonly string[];
  readonly playerUnitIds: readonly string[];
  readonly opponentUnitIds: readonly string[];
  readonly sideCounts: {
    readonly player: number;
    readonly opponent: number;
  };
  readonly config: ContinuityProof['config'];
}

test.setTimeout(90_000);

async function waitForE2EStores(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const win = window as unknown as {
        __E2E_MODE__?: boolean;
        __ZUSTAND_STORES__?: Record<string, unknown>;
      };
      const stores = win.__ZUSTAND_STORES__;
      return Boolean(
        win.__E2E_MODE__ &&
        stores?.campaign &&
        stores.force &&
        stores.pilot &&
        stores.encounter &&
        stores.gameplay,
      );
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function assignmentIdsForForce(
  page: Page,
  forceId: string,
  count: number,
): Promise<string[]> {
  return page.evaluate(
    ({ id, requestedCount }) => {
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: {
            force?: {
              getState: () => {
                forces: Array<{
                  id: string;
                  assignments: readonly AssignmentSlot[];
                }>;
              };
            };
          };
        }
      ).__ZUSTAND_STORES__;

      const force = stores?.force
        ?.getState()
        .forces.find((candidate) => candidate.id === id);
      const assignmentIds =
        force?.assignments.slice(0, requestedCount).map((slot) => slot.id) ??
        [];
      if (assignmentIds.length < requestedCount) {
        throw new Error(
          `Force ${id} only has ${assignmentIds.length} assignment slots; ${requestedCount} required`,
        );
      }
      return assignmentIds;
    },
    { id: forceId, requestedCount: count },
  );
}

async function createAssignedLance({
  page,
  forceName,
  pilotName,
  campaignId,
  unitId = PLAYER_UNIT_ID,
  unitIds,
}: {
  readonly page: Page;
  readonly forceName: string;
  readonly pilotName: string;
  readonly campaignId?: string;
  readonly unitId?: string;
  readonly unitIds?: readonly string[];
}): Promise<string> {
  const forceId = await createTestLance(page, forceName, 'Mercenary');
  expect(forceId).toBeTruthy();

  const selectedUnitIds = unitIds ?? [unitId];
  const assignmentIds = await assignmentIdsForForce(
    page,
    forceId!,
    selectedUnitIds.length,
  );

  for (let index = 0; index < selectedUnitIds.length; index += 1) {
    const selectedUnitId = selectedUnitIds[index]!;
    const pilotId = await createRegularPilot(page, `${pilotName} ${index + 1}`);
    if (!pilotId) throw new Error('Failed to create campaign pilot');

    const slotId = assignmentIds[index]!;
    if (campaignId) {
      await assignCampaignUnit(page, {
        campaignId,
        slotId,
        pilotId,
        pilotName: `${pilotName} ${index + 1}`,
        unitId: selectedUnitId,
      });
    } else {
      await expect(
        assignPilotAndUnit(page, slotId, pilotId, selectedUnitId),
      ).resolves.toBe(true);
    }
  }

  return forceId!;
}

/** Mirror the roster and force link written by campaign mission materialization. */
async function assignCampaignUnit(
  page: Page,
  assignment: {
    readonly campaignId: string;
    readonly slotId: string;
    readonly pilotId: string;
    readonly pilotName: string;
    readonly unitId: string;
  },
) {
  await page.evaluate(
    async ({ campaignId, slotId, pilotId, pilotName, unitId }) => {
      const { campaignRoster } = (
        window as unknown as {
          __ZUSTAND_STORES__: {
            campaignRoster: {
              getState: () => {
                campaignId: string | null;
                initRoster: (id: string) => void;
                addUnit: (unit: Record<string, unknown>) => void;
                addPilot: (pilot: Record<string, unknown>) => void;
              };
            };
          };
        }
      ).__ZUSTAND_STORES__;
      const roster = campaignRoster.getState();
      if (roster.campaignId !== campaignId) roster.initRoster(campaignId);
      const rosterUnitId = `instance-${slotId}`;
      roster.addUnit({
        unitId: rosterUnitId,
        unitRef: unitId,
        unitSource: 'canonical',
        unitName: unitId,
        chassisVariant: unitId,
        pilotId,
        readiness: 'Ready',
      });
      roster.addPilot({
        pilotId,
        pilotName,
        status: 'active',
        wounds: 0,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        primaryRole: 'Pilot',
        rankIndex: 0,
        hireDate: new Date(),
        assignedUnitId: rosterUnitId,
      });
      const response = await fetch(
        `/api/forces/assignments/${encodeURIComponent(slotId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pilotId, unitId, campaignId, rosterUnitId }),
        },
      );
      if (!response.ok || !(await response.json()).success) {
        throw new Error(
          `Could not link the roster assignment (${response.status})`,
        );
      }
    },
    assignment,
  );
}

async function checkRecordedOpening(page: Page, campaignId: string) {
  const opening = await page.evaluate(() => {
    const { gameplay } = (
      window as unknown as {
        __ZUSTAND_STORES__: {
          gameplay: {
            getState: () => {
              session: {
                id: string;
                config: { seed?: number };
                events: readonly { gameId: string; payload: unknown }[];
              };
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;
    const { id, config, events } = gameplay.getState().session;
    return { id, seed: config.seed, first: events[0] };
  });
  expect(Number.isSafeInteger(opening.seed)).toBe(true);
  expect(opening.first).toMatchObject({
    gameId: opening.id,
    payload: {
      // Newly launched campaigns opt into alternating turns.
      replayFidelityVersion: 4,
      config: {
        campaignId,
        seed: opening.seed,
        houseRules: {
          baseId: 'mekstation',
          baseVersion: 1,
          sourceRevision: 1,
          values: { rangedPenaltyPerWound: 1, hullDownCover: 'replace' },
        },
      },
    },
  });
}

async function createCampaignEncounter(
  page: Page,
  label: string,
  options: CampaignEncounterOptions = {},
): Promise<CampaignEncounterContext> {
  const campaignId = await createMinimalCampaign(page);
  const missionId = `mission-${Date.now()}-${label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}`;
  const playerForceId = await createAssignedLance({
    page,
    campaignId,
    forceName: `${label} Player Lance`,
    pilotName: `${label} Player Pilot`,
    unitIds: options.playerUnitIds ?? [PLAYER_UNIT_ID],
  });
  await saveCampaignInContext(page);
  const opponentForceId = await createAssignedLance({
    page,
    forceName: `${label} Opponent Lance`,
    pilotName: `${label} Opponent Pilot`,
    unitIds: options.opponentUnitIds ?? [OPPONENT_UNIT_ID],
  });
  const encounterName = `${label} Encounter`;
  const encounterId = await createEncounterWithForces(
    page,
    encounterName,
    playerForceId,
    opponentForceId,
    {
      description: `${label} strict continuity encounter`,
      template: options.template,
    },
  );
  if (!encounterId) {
    throw new Error(`Failed to create ${label} encounter`);
  }

  return { campaignId, missionId, encounterId, encounterName };
}

async function getContinuityProof(page: Page): Promise<ContinuityProof> {
  return page.evaluate(() => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: {
            getState: () => {
              pendingBattleOutcomes: Array<{
                matchId: string;
                contractId: string;
                scenarioId: string;
              }>;
              processedBattleIds: string[];
            };
          };
          gameplay?: {
            getState: () => {
              session: {
                id: string;
                config: ContinuityProof['config'];
                events: Array<{
                  payload: {
                    hexTerrain?: Array<{
                      coordinate: { q: number; r: number };
                      features: Array<{ type: string }>;
                    }>;
                  };
                }>;
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;
    const session = stores?.gameplay?.getState().session ?? null;
    const campaign = stores?.campaign?.getState();
    return {
      sessionId: session?.id ?? null,
      config: session?.config ?? null,
      roughHexes: (session?.events[0]?.payload.hexTerrain ?? [])
        .filter(({ features }) => features.some(({ type }) => type === 'rough'))
        .map(({ coordinate: { q, r } }) => `hex-${q}-${r}`)
        .sort(),
      pendingBattleOutcomes:
        campaign?.pendingBattleOutcomes.map((outcome) => ({
          matchId: outcome.matchId,
          contractId: outcome.contractId,
          scenarioId: outcome.scenarioId,
        })) ?? [],
      processedBattleIds: campaign?.processedBattleIds ?? [],
    };
  });
}

async function getLaunchedRosterProof(
  page: Page,
): Promise<LaunchedRosterProof> {
  return page.evaluate(() => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          gameplay?: {
            getState: () => {
              session: {
                id: string;
                config: ContinuityProof['config'];
                currentState: {
                  units: Record<
                    string,
                    {
                      side?: string;
                    }
                  >;
                };
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;
    const session = stores?.gameplay?.getState().session;
    if (!session) {
      throw new Error('Gameplay session not available for roster proof');
    }

    const entries = Object.entries(session.currentState.units);
    const playerUnitIds = entries
      .filter(([, unit]) => unit.side === 'player')
      .map(([id]) => id)
      .sort();
    const opponentUnitIds = entries
      .filter(([, unit]) => unit.side === 'opponent')
      .map(([id]) => id)
      .sort();

    return {
      sessionId: session.id,
      unitIds: entries.map(([id]) => id).sort(),
      playerUnitIds,
      opponentUnitIds,
      sideCounts: {
        player: playerUnitIds.length,
        opponent: opponentUnitIds.length,
      },
      config: session.config,
    };
  });
}

async function resolveInteractiveBattleByWeaponAttack(
  page: Page,
): Promise<AttackResolutionProof> {
  const advance = await page.evaluateHandle(makeAdvanceFixturePhase);
  try {
    return await page.evaluate(
      ({ attackerId, targetId, advanceSessionPhase }) => {
        const stores = (
          window as unknown as {
            __ZUSTAND_STORES__?: {
              gameplay?: {
                getState: () => {
                  interactiveSession: {
                    getSession: () => {
                      id: string;
                      currentState: {
                        phase: string;
                        status: string;
                        result?: { winner?: string; reason?: string };
                        units: Record<
                          string,
                          {
                            position: { q: number; r: number };
                            facing: number;
                            side?: string;
                            destroyed: boolean;
                            destroyedLocations?: string[];
                            hasRetreated?: boolean;
                            hasEjected?: boolean;
                            pilotConscious?: boolean;
                          }
                        >;
                      };
                      events: Array<{
                        type: string;
                        payload?: Record<string, unknown>;
                      }>;
                    };
                    getAvailableActions?: (unitId: string) => {
                      validTargets: Array<{
                        unitId: string;
                        weapons: string[];
                      }>;
                    };
                    applyAttack: (
                      attackerId: string,
                      targetId: string,
                      weaponIds: readonly string[],
                    ) => void;
                    advancePhase: () => void;
                  } & Record<string, unknown>;
                  advanceInteractivePhase: () => void;
                  checkGameOver?: () => boolean;
                };
                setState?: (state: Record<string, unknown>) => void;
              };
            };
          }
        ).__ZUSTAND_STORES__;
        const gameplay = stores?.gameplay;
        if (!gameplay) throw new Error('Gameplay store not exposed');

        const getInteractiveSession = () => {
          const interactiveSession = gameplay.getState().interactiveSession;
          if (!interactiveSession) {
            throw new Error('Interactive session not available');
          }
          return interactiveSession;
        };
        const syncStoreSession = () => {
          gameplay.setState?.({
            session: getInteractiveSession().getSession(),
          });
        };

        for (let i = 0; i < 6; i += 1) {
          if (
            getInteractiveSession().getSession().currentState.phase ===
            'weapon_attack'
          ) {
            break;
          }
          advanceSessionPhase();
        }

        const interactiveSession = getInteractiveSession();
        let session = interactiveSession.getSession();
        if (session.currentState.phase !== 'weapon_attack') {
          throw new Error(
            `Expected weapon_attack phase, found ${session.currentState.phase}`,
          );
        }

        // Campaign launches mint side-prefixed session unit ids
        // (`player-1-atlas-as7-d`) -- the dual-id-construction collision fix.
        // Resolve by exact id OR side-prefixed suffix so the helper serves
        // both quick-game (raw) and campaign (prefixed) sessions.
        const unitEntries = Object.entries(session.currentState.units);
        const resolveUnitId = (rawId: string, side: string): string | null => {
          const hit = unitEntries.find(
            ([id, unit]) =>
              (id === rawId ||
                (id.startsWith(`${side}-`) && id.endsWith(`-${rawId}`))) &&
              (unit.side === undefined || unit.side === side),
          );
          return hit ? hit[0] : null;
        };
        const resolvedAttackerId = resolveUnitId(attackerId, 'player');
        const resolvedTargetId = resolveUnitId(targetId, 'opponent');
        const attacker = resolvedAttackerId
          ? session.currentState.units[resolvedAttackerId]
          : undefined;
        const target = resolvedTargetId
          ? session.currentState.units[resolvedTargetId]
          : undefined;
        if (resolvedAttackerId) attackerId = resolvedAttackerId;
        if (resolvedTargetId) targetId = resolvedTargetId;
        if (!attacker || !target) {
          throw new Error('Expected attacker and target units to be present');
        }

        const candidateTargetHexes = [
          { q: 0, r: -2 },
          { q: 2, r: -2 },
          { q: 2, r: 0 },
          { q: 0, r: 2 },
          { q: -2, r: 2 },
          { q: -2, r: 0 },
        ];

        const runtimeContext = Reflect.get(
          interactiveSession,
          'runtimeContext',
        ) as
          | {
              d6Roller?: () => number;
              weaponsByUnit?: Map<
                string,
                readonly { id: string; destroyed?: boolean }[]
              >;
            }
          | undefined;
        if (!runtimeContext) {
          throw new Error('Interactive session runtime context not available');
        }
        const deterministicRolls = [6, 6];
        let rollIndex = 0;
        runtimeContext.d6Roller = () =>
          deterministicRolls[rollIndex++ % deterministicRolls.length] ?? 6;

        const chooseWeaponIds = (weaponIds: readonly string[]): string[] => {
          const directWeapons = weaponIds.filter((id) => {
            const normalized = id.toLowerCase();
            return (
              !normalized.includes('lrm') &&
              !normalized.includes('srm') &&
              !normalized.includes('missile') &&
              !normalized.includes('ams')
            );
          });
          return directWeapons.length > 0 ? directWeapons : [...weaponIds];
        };

        const placeUnitsAndPickWeapons = (): string[] => {
          const current = getInteractiveSession().getSession();
          const currentAttacker = current.currentState.units[attackerId];
          const currentTarget = current.currentState.units[targetId];
          if (!currentAttacker || !currentTarget) {
            throw new Error('Expected attacker and target units during attack');
          }

          for (let facing = 0; facing < 6; facing += 1) {
            currentAttacker.position = { q: 0, r: 0 };
            currentAttacker.facing = facing;
            for (const position of candidateTargetHexes) {
              currentTarget.position = position;
              syncStoreSession();
              const weaponIds = chooseWeaponIds(
                runtimeContext.weaponsByUnit
                  ?.get(attackerId)
                  ?.filter((weapon) => !weapon.destroyed)
                  .map((weapon) => weapon.id) ?? [],
              );
              if (weaponIds.length > 0) {
                return weaponIds;
              }
            }
          }

          const actions =
            getInteractiveSession().getAvailableActions?.(attackerId);
          throw new Error(
            `No usable weapon attack was available: ${JSON.stringify({
              phase: current.currentState.phase,
              status: current.currentState.status,
              attacker: {
                side: currentAttacker.side ?? null,
                destroyed: currentAttacker.destroyed,
                hasRetreated: currentAttacker.hasRetreated ?? false,
                hasEjected: currentAttacker.hasEjected ?? false,
                pilotConscious: currentAttacker.pilotConscious ?? null,
              },
              target: {
                side: currentTarget.side ?? null,
                destroyed: currentTarget.destroyed,
                hasRetreated: currentTarget.hasRetreated ?? false,
                hasEjected: currentTarget.hasEjected ?? false,
                pilotConscious: currentTarget.pilotConscious ?? null,
              },
              validTargets: actions?.validTargets ?? [],
              weaponMapIds:
                runtimeContext.weaponsByUnit
                  ?.get(attackerId)
                  ?.map((weapon) => weapon.id) ?? [],
            })}`,
          );
        };

        const advanceToWeaponPhase = () => {
          for (let i = 0; i < 12; i += 1) {
            const current = getInteractiveSession().getSession().currentState;
            if (
              current.status === 'completed' ||
              current.phase === 'weapon_attack'
            ) {
              return;
            }
            advanceSessionPhase();
          }
          const currentPhase =
            getInteractiveSession().getSession().currentState.phase;
          throw new Error(
            `Unable to reach weapon_attack phase from ${currentPhase}`,
          );
        };

        const beforeEventCount = session.events.length;
        const phaseBefore = session.currentState.phase;
        const usedWeaponIds = new Set<string>();
        let attackCycles = 0;
        for (let cycle = 0; cycle < 8; cycle += 1) {
          session = getInteractiveSession().getSession();
          if (session.currentState.status === 'completed') break;
          advanceToWeaponPhase();
          session = getInteractiveSession().getSession();
          if (session.currentState.status === 'completed') break;

          const weaponIds = placeUnitsAndPickWeapons();
          for (const id of weaponIds) usedWeaponIds.add(id);
          rollIndex = 0;
          getInteractiveSession().applyAttack(attackerId, targetId, weaponIds);
          syncStoreSession();
          attackCycles += 1;
          advanceSessionPhase();
        }

        session = getInteractiveSession().getSession();
        const newEvents = session.events.slice(beforeEventCount);
        const result = session.currentState.result;
        return {
          sessionId: session.id,
          phaseBefore,
          phaseAfter: session.currentState.phase,
          status: session.currentState.status,
          winner: result?.winner ?? null,
          reason: result?.reason ?? null,
          weaponIds: Array.from(usedWeaponIds),
          attackCycles,
          eventTypes: newEvents.map((event) => event.type),
          destroyedOpponent: Boolean(
            session.currentState.units[targetId]?.destroyed,
          ),
          opponentUnits: Object.entries(session.currentState.units)
            .filter(([, unit]) => unit.side === 'opponent')
            .map(([id, unit]) => ({
              id,
              destroyed: Boolean(unit.destroyed),
              hasRetreated: Boolean(unit.hasRetreated),
              hasEjected: Boolean(unit.hasEjected),
              side: unit.side ?? null,
            })),
        };
      },
      {
        attackerId: PLAYER_UNIT_ID,
        targetId: OPPONENT_UNIT_ID,
        advanceSessionPhase: advance,
      },
    );
  } finally {
    await advance.dispose();
  }
}

test.describe('encounter-combat campaign continuity', () => {
  test(
    'Quick Resolve keeps the campaign and mission without launching a battle',
    { tag: ['@campaign', '@encounter', '@combat'] },
    async ({ page }) => {
      await page.goto('/gameplay');
      await waitForE2EStores(page);
      const { campaignId, missionId, encounterId, encounterName } =
        await createCampaignEncounter(page, 'Continuity Forecast', {
          template: 'duel',
        });
      const path = `/gameplay/encounters/${encounterId}`;
      const api = `/api/encounters/${encounterId}`;
      const sessionWrites: string[] = [];
      page.on('request', (request) => {
        if (
          new URL(request.url()).pathname === api + '/session' &&
          request.method() !== 'GET'
        )
          sessionWrites.push(request.method());
      });
      const reviewed = () =>
        page.waitForResponse(
          (response) => {
            const url = new URL(response.url());
            return (
              url.pathname === api + '/battle-rules' &&
              url.searchParams.get('campaignId') === campaignId &&
              response.ok()
            );
          },
          { timeout: 30000 },
        );
      const [preview] = await Promise.all([
        reviewed(),
        page.goto(path + '?' + new URLSearchParams({ campaignId, missionId })),
      ]);
      expect(await preview.json()).toMatchObject({
        campaignId,
        encounterId,
        selection: { revision: 1 },
      });
      const prepare = page.getByTestId('quick-resolve-btn');
      await expect(prepare).toBeEnabled({ timeout: 20000 });
      const before = await getContinuityProof(page);
      await prepare.click();
      await page.getByTestId('quick-resolve-runs-25').click({ timeout: 20000 });
      await page.getByTestId('quick-resolve-run-btn').click();
      const summary = page.getByTestId('quick-resolve-summary');
      await expect(summary).toContainText('Quick Resolve: 25 runs', {
        timeout: 90000,
      });
      await expect(
        page.getByTestId('toast-container').getByText(/Batch complete/),
      ).toHaveCount(1);
      const full = summary.getByTestId('quick-resolve-view-full-link');
      const [next] = await Promise.all([reviewed(), full.click()]);
      expect(await next.json()).toEqual(await preview.json());
      await page.waitForURL(
        (url) =>
          url.pathname === path + '/sim' &&
          url.searchParams.get('campaignId') === campaignId &&
          url.searchParams.get('missionId') === missionId,
      );
      await expect(page.getByTestId('quick-sim-start-btn')).toBeEnabled({
        timeout: 20000,
      });
      const returnToEncounter = async () => {
        const back = page
          .getByRole('navigation', { name: 'Breadcrumb' })
          .getByRole('link', { name: encounterName, exact: true });
        await Promise.all([
          page.waitForURL(
            (url) =>
              url.pathname === path &&
              url.searchParams.get('campaignId') === campaignId &&
              url.searchParams.get('missionId') === missionId,
          ),
          back.click(),
        ]);
        await expect(prepare).toBeEnabled({ timeout: 20000 });
      };
      await returnToEncounter();
      await page.getByTestId('launch-encounter-btn').click();
      await expect(page.getByTestId('mode-selection')).toBeVisible({
        timeout: 20000,
      });
      await returnToEncounter();
      expect(await getContinuityProof(page)).toEqual(before);
      expect(sessionWrites).toEqual([]);
    },
  );

  test(
    'auto-resolved pre-battle launch queues and applies a campaign outcome',
    { tag: ['@campaign', '@encounter', '@combat', '@smoke'] },
    async ({ page }) => {
      await page.goto('/gameplay');
      await waitForE2EStores(page);

      const { campaignId, missionId, encounterId, encounterName } =
        await createCampaignEncounter(page, 'Continuity Auto');

      await page.goto(
        `/gameplay/encounters/${encounterId}?campaignId=${campaignId}&missionId=${missionId}`,
      );
      await expect(page.getByTestId('encounter-detail-page')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled({
        timeout: 20_000,
      });
      await page.getByTestId('launch-encounter-btn').click();
      await page.waitForURL(
        (url) =>
          url.pathname === `/gameplay/encounters/${encounterId}/pre-battle` &&
          url.searchParams.get('campaignId') === campaignId &&
          url.searchParams.get('missionId') === missionId,
        { timeout: 20_000 },
      );
      await expect(
        page.getByRole('heading', {
          name: `Pre-Battle: ${encounterName}`,
        }),
      ).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('mode-selection')).toBeVisible();
      await expect(page.getByTestId('battle-rules-summary')).toContainText(
        'Using defaults',
      );
      await expect(page.getByTestId('auto-resolve-btn')).toBeEnabled();

      await page.getByTestId('auto-resolve-btn').click();

      await page.waitForURL(
        new RegExp(
          `/gameplay/games/[^?]+\\?campaignId=${campaignId}&missionId=${missionId}`,
        ),
        { timeout: 30_000 },
      );
      await expect(page.getByTestId('game-completed')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('return-to-campaign-btn')).toBeVisible();

      await checkRecordedOpening(page, campaignId);
      const queued = await getContinuityProof(page);
      expect(queued.sessionId).toBeTruthy();
      expect(queued.config).toMatchObject({
        campaignId,
        contractId: missionId,
        scenarioId: encounterId,
        encounterId,
      });
      expect(queued.pendingBattleOutcomes).toContainEqual({
        matchId: queued.sessionId!,
        contractId: missionId,
        scenarioId: encounterId,
      });

      await page.goto(`/gameplay/games/${queued.sessionId}/review`);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });
      await page.getByTestId('apply-outcome-cta').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/campaigns/${campaignId}\\?pendingBattle=${queued.sessionId}`,
        ),
        { timeout: 20_000 },
      );

      const applied = await getContinuityProof(page);
      expect(applied.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: queued.sessionId }),
      );
      expect(applied.processedBattleIds).toContain(queued.sessionId);
    },
  );

  test(
    'interactive pre-battle launch queues, reloads, and applies a campaign outcome',
    { tag: ['@campaign', '@encounter', '@combat', '@smoke'] },
    async ({ page }) => {
      await page.goto('/gameplay');
      await waitForE2EStores(page);

      const { campaignId, missionId, encounterId, encounterName } =
        await createCampaignEncounter(page, 'Continuity Interactive');

      await page.goto(
        `/gameplay/encounters/${encounterId}?campaignId=${campaignId}&missionId=${missionId}`,
      );
      await expect(page.getByTestId('encounter-detail-page')).toBeVisible({
        timeout: 20_000,
      });
      await page.getByTestId('launch-encounter-btn').click();
      await page.waitForURL(
        (url) =>
          url.pathname === `/gameplay/encounters/${encounterId}/pre-battle` &&
          url.searchParams.get('campaignId') === campaignId &&
          url.searchParams.get('missionId') === missionId,
        { timeout: 20_000 },
      );
      await expect(
        page.getByRole('heading', {
          name: `Pre-Battle: ${encounterName}`,
        }),
      ).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('play-manually-btn')).toBeEnabled();

      await expect(page.getByTestId('battle-rules-summary')).toContainText(
        'Using defaults',
      );
      await page.getByTestId('play-manually-btn').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/games/[^?]+\\?campaignId=${campaignId}&missionId=${missionId}`,
        ),
        { timeout: 30_000 },
      );
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });
      await expect(battlePhase(page)).toBeVisible({
        timeout: 20_000,
      });

      await checkRecordedOpening(page, campaignId);
      const launched = await getContinuityProof(page);
      expect(launched.sessionId).toBeTruthy();
      expect(launched.config).toMatchObject({
        campaignId,
        contractId: missionId,
        scenarioId: encounterId,
        encounterId,
      });
      expect(launched.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: launched.sessionId }),
      );

      await concedeLocalBattle(page);
      await page.waitForURL(
        new RegExp(`/gameplay/games/${launched.sessionId}/victory`),
        { timeout: 20_000 },
      );

      await expect
        .poll(async () => {
          const queued = await getContinuityProof(page);
          return queued.pendingBattleOutcomes.some(
            (outcome) =>
              outcome.matchId === launched.sessionId &&
              outcome.contractId === missionId &&
              outcome.scenarioId === encounterId,
          );
        })
        .toBe(true);

      await page.goto(`/gameplay/games/${launched.sessionId}/review`);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });
      await page.reload();
      await waitForE2EStores(page);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });

      const queuedAfterReload = await getContinuityProof(page);
      expect(queuedAfterReload.pendingBattleOutcomes).toContainEqual({
        matchId: launched.sessionId!,
        contractId: missionId,
        scenarioId: encounterId,
      });

      await page.getByTestId('apply-outcome-cta').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/campaigns/${campaignId}\\?pendingBattle=${launched.sessionId}`,
        ),
        { timeout: 20_000 },
      );

      const applied = await getContinuityProof(page);
      expect(applied.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: launched.sessionId }),
      );
      expect(applied.processedBattleIds).toContain(launched.sessionId);

      await page.reload();
      await waitForE2EStores(page);
      const appliedAfterReload = await getContinuityProof(page);
      expect(appliedAfterReload.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: launched.sessionId }),
      );
      expect(appliedAfterReload.processedBattleIds).toContain(
        launched.sessionId!,
      );
    },
  );

  test(
    'custom-template pre-battle scenario authoring persists into campaign combat resolution',
    { tag: ['@campaign', '@encounter', '@combat', '@smoke'] },
    async ({ page }) => {
      await page.goto('/gameplay');
      await waitForE2EStores(page);

      const { campaignId, missionId, encounterId, encounterName } =
        await createCampaignEncounter(page, 'Continuity Custom Scenario', {
          template: 'custom',
        });

      await page.goto(
        `/gameplay/encounters/${encounterId}?campaignId=${campaignId}&missionId=${missionId}`,
      );
      await expect(page.getByTestId('encounter-detail-page')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('encounter-template')).toContainText(
        'Custom',
      );
      await expect(page.getByTestId('map-size')).toContainText('13x13');
      await expect(page.getByTestId('map-terrain')).toContainText('Clear');
      await expect(page.getByTestId('victory-condition-0')).toContainText(
        'Destroy All Enemies',
      );

      await page.getByTestId('launch-encounter-btn').click();
      await page.waitForURL(
        (url) =>
          url.pathname === `/gameplay/encounters/${encounterId}/pre-battle` &&
          url.searchParams.get('campaignId') === campaignId &&
          url.searchParams.get('missionId') === missionId,
        { timeout: 20_000 },
      );
      await expect(
        page.getByRole('heading', {
          name: `Pre-Battle: ${encounterName}`,
        }),
      ).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('scenario-template-card')).toContainText(
        'Custom',
      );
      await expect(page.getByTestId('map-config-editor')).toBeVisible();
      await expect(page.getByTestId('map-info-card')).toContainText('13x13');

      await page.getByTestId('map-radius-select').selectOption('12');
      await page.getByTestId('terrain-preset-select').selectOption('rough');
      await expect(page.getByTestId('map-radius-select')).toHaveValue('12');
      await expect(page.getByTestId('terrain-preset-select')).toHaveValue(
        'rough',
      );
      await expect(page.getByTestId('map-info-card')).toContainText('25x25');
      await expect(page.getByTestId('map-info-card')).toContainText('Rough');
      await page.locator('summary', { hasText: /^Map$/ }).click();
      const roughOnMap = page.locator('[data-terrain="rough"]');
      const drawnRough = async () =>
        roughOnMap.evaluateAll((hexes) =>
          hexes.map((hex) => hex.getAttribute('data-testid')).sort(),
        );
      const usualMap = await drawnRough();
      await page.getByRole('button', { name: 'New Map' }).click();
      await expect.poll(drawnRough).not.toEqual(usualMap);
      const chosenMap = await drawnRough();
      expect(chosenMap.length).toBeGreaterThan(0);
      await expect(page.getByTestId('scenario-rules-editor')).toBeVisible();
      await page
        .getByTestId('victory-condition-select')
        .selectOption('cripple');
      await page.getByTestId('cripple-threshold-input').fill('65');
      await page.getByTestId('turn-limit-input').fill('10');
      await page.getByTestId('optional-rule-tacops_los1').check();
      await expect(page.getByTestId('victory-condition-select')).toHaveValue(
        'cripple',
      );
      await expect(page.getByTestId('cripple-threshold-input')).toHaveValue(
        '65',
      );
      await expect(page.getByTestId('turn-limit-input')).toHaveValue('10');
      await expect(page.getByTestId('optional-rule-tacops_los1')).toBeChecked();

      await expect(page.getByTestId('play-manually-btn')).toBeEnabled();
      await expect(page.getByTestId('battle-rules-summary')).toContainText(
        'Using defaults',
      );
      await page.getByTestId('play-manually-btn').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/games/[^?]+\\?campaignId=${campaignId}&missionId=${missionId}`,
        ),
        { timeout: 30_000 },
      );
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });
      await expect(battlePhase(page)).toBeVisible({
        timeout: 20_000,
      });

      await checkRecordedOpening(page, campaignId);
      const launched = await getContinuityProof(page);
      expect(launched.sessionId).toBeTruthy();
      expect(launched.config).toMatchObject({
        campaignId,
        contractId: missionId,
        scenarioId: encounterId,
        encounterId,
        mapRadius: 12,
        turnLimit: 10,
        victoryConditions: ['cripple_force:65', 'turn_limit:10'],
        optionalRules: ['tacops_los1'],
      });
      // The battle is fought on the map that was shown.
      expect(launched.roughHexes).toEqual(chosenMap);
      expect(launched.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: launched.sessionId }),
      );

      await concedeLocalBattle(page);
      await page.waitForURL(
        new RegExp(`/gameplay/games/${launched.sessionId}/victory`),
        { timeout: 20_000 },
      );

      await expect
        .poll(async () => {
          const queued = await getContinuityProof(page);
          return queued.pendingBattleOutcomes.some(
            (outcome) =>
              outcome.matchId === launched.sessionId &&
              outcome.contractId === missionId &&
              outcome.scenarioId === encounterId,
          );
        })
        .toBe(true);

      await page.goto(`/gameplay/games/${launched.sessionId}/review`);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });
      await page.reload();
      await waitForE2EStores(page);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });

      const queuedAfterReload = await getContinuityProof(page);
      expect(queuedAfterReload.pendingBattleOutcomes).toContainEqual({
        matchId: launched.sessionId!,
        contractId: missionId,
        scenarioId: encounterId,
      });

      await page.getByTestId('apply-outcome-cta').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/campaigns/${campaignId}\\?pendingBattle=${launched.sessionId}`,
        ),
        { timeout: 20_000 },
      );

      const applied = await getContinuityProof(page);
      expect(applied.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: launched.sessionId }),
      );
      expect(applied.processedBattleIds).toContain(launched.sessionId);
    },
  );

  test(
    'multi-unit campaign pre-battle launch preserves both side rosters through post-battle application',
    { tag: ['@campaign', '@encounter', '@combat', '@smoke'] },
    async ({ page }) => {
      await page.goto('/gameplay');
      await waitForE2EStores(page);

      const { campaignId, missionId, encounterId, encounterName } =
        await createCampaignEncounter(page, 'Continuity Multi Unit', {
          playerUnitIds: PLAYER_MULTI_UNIT_IDS,
          opponentUnitIds: OPPONENT_MULTI_UNIT_IDS,
        });

      await page.goto(
        `/gameplay/encounters/${encounterId}?campaignId=${campaignId}&missionId=${missionId}`,
      );
      await expect(page.getByTestId('encounter-detail-page')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled({
        timeout: 20_000,
      });
      await page.getByTestId('launch-encounter-btn').click();
      await page.waitForURL(
        (url) =>
          url.pathname === `/gameplay/encounters/${encounterId}/pre-battle` &&
          url.searchParams.get('campaignId') === campaignId &&
          url.searchParams.get('missionId') === missionId,
        { timeout: 20_000 },
      );
      await expect(
        page.getByRole('heading', {
          name: `Pre-Battle: ${encounterName}`,
        }),
      ).toBeVisible({
        timeout: 20_000,
      });

      await expect(page.getByTestId('play-manually-btn')).toBeEnabled();
      await expect(page.getByTestId('battle-rules-summary')).toContainText(
        'Using defaults',
      );
      await page.getByTestId('play-manually-btn').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/games/[^?]+\\?campaignId=${campaignId}&missionId=${missionId}`,
        ),
        { timeout: 30_000 },
      );
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });
      await expect(battlePhase(page)).toBeVisible({
        timeout: 20_000,
      });

      await checkRecordedOpening(page, campaignId);
      const launched = await getLaunchedRosterProof(page);
      expect(launched.config).toMatchObject({
        campaignId,
        contractId: missionId,
        scenarioId: encounterId,
        encounterId,
      });
      expect(launched.sideCounts).toEqual({ player: 2, opponent: 2 });
      // Session unit ids are side-prefixed (`player-1-<unitId>`) since the
      // dual-id-construction collision fix -- assert the roster survives by
      // suffix, tolerating either the raw or the prefixed scheme.
      const expectSideRoster = (
        ids: readonly string[],
        side: 'player' | 'opponent',
        rawIds: readonly string[],
      ): void => {
        expect(ids).toHaveLength(rawIds.length);
        for (const raw of rawIds) {
          expect(
            ids.some(
              (id) =>
                id === raw ||
                (id.startsWith(`${side}-`) && id.endsWith(`-${raw}`)),
            ),
            `${side} roster SHALL retain ${raw} (got: ${ids.join(', ')})`,
          ).toBe(true);
        }
      };
      expectSideRoster(launched.playerUnitIds, 'player', PLAYER_MULTI_UNIT_IDS);
      expectSideRoster(
        launched.opponentUnitIds,
        'opponent',
        OPPONENT_MULTI_UNIT_IDS,
      );
      expect(launched.unitIds).toHaveLength(
        PLAYER_MULTI_UNIT_IDS.length + OPPONENT_MULTI_UNIT_IDS.length,
      );

      await concedeLocalBattle(page);
      await page.waitForURL(
        new RegExp(`/gameplay/games/${launched.sessionId}/victory`),
        { timeout: 20_000 },
      );

      await expect
        .poll(async () => {
          const queued = await getContinuityProof(page);
          return queued.pendingBattleOutcomes.some(
            (outcome) =>
              outcome.matchId === launched.sessionId &&
              outcome.contractId === missionId &&
              outcome.scenarioId === encounterId,
          );
        })
        .toBe(true);

      await page.goto(`/gameplay/games/${launched.sessionId}/review`);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });
      await page.getByTestId('apply-outcome-cta').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/campaigns/${campaignId}\\?pendingBattle=${launched.sessionId}`,
        ),
        { timeout: 20_000 },
      );

      const applied = await getContinuityProof(page);
      expect(applied.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: launched.sessionId }),
      );
      expect(applied.processedBattleIds).toContain(launched.sessionId);
    },
  );

  test(
    'interactive weapon attack resolution queues, reloads, and applies a campaign outcome',
    { tag: ['@campaign', '@encounter', '@combat', '@smoke'] },
    async ({ page }) => {
      await page.goto('/gameplay');
      await waitForE2EStores(page);

      const { campaignId, missionId, encounterId, encounterName } =
        await createCampaignEncounter(page, 'Continuity Attack');

      await page.goto(
        `/gameplay/encounters/${encounterId}?campaignId=${campaignId}&missionId=${missionId}`,
      );
      await expect(page.getByTestId('encounter-detail-page')).toBeVisible({
        timeout: 20_000,
      });
      // Launch stays disabled until server validation of both forces finishes.
      await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled({
        timeout: 20_000,
      });
      await page.getByTestId('launch-encounter-btn').click();
      await page.waitForURL(
        (url) =>
          url.pathname === `/gameplay/encounters/${encounterId}/pre-battle` &&
          url.searchParams.get('campaignId') === campaignId &&
          url.searchParams.get('missionId') === missionId,
        { timeout: 20_000 },
      );
      await expect(
        page.getByRole('heading', {
          name: `Pre-Battle: ${encounterName}`,
        }),
      ).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('battle-rules-summary')).toContainText(
        'Using defaults',
      );
      await page.getByTestId('play-manually-btn').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/games/[^?]+\\?campaignId=${campaignId}&missionId=${missionId}`,
        ),
        { timeout: 30_000 },
      );
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });

      await checkRecordedOpening(page, campaignId);
      const proof = await resolveInteractiveBattleByWeaponAttack(page);
      expect(proof.sessionId).toBeTruthy();
      expect(proof.phaseBefore).toBe('weapon_attack');
      expect(proof.status, JSON.stringify(proof, null, 2)).toBe('completed');
      expect(proof.reason).not.toBe('concede');
      expect(proof.attackCycles).toBeGreaterThan(0);
      expect(proof.weaponIds.length).toBeGreaterThan(0);
      expect(proof.weaponIds.some((id) => id.includes('medium-laser'))).toBe(
        true,
      );
      expect(proof.destroyedOpponent).toBe(true);
      expect(proof.eventTypes).toEqual(
        expect.arrayContaining([
          'attack_declared',
          'attack_resolved',
          'damage_applied',
          'unit_destroyed',
          'game_ended',
        ]),
      );
      await expect(page.getByTestId('game-completed')).toBeVisible({
        timeout: 20_000,
      });

      await expect
        .poll(async () => {
          const queued = await getContinuityProof(page);
          return queued.pendingBattleOutcomes.some(
            (outcome) =>
              outcome.matchId === proof.sessionId &&
              outcome.contractId === missionId &&
              outcome.scenarioId === encounterId,
          );
        })
        .toBe(true);

      await page.goto(`/gameplay/games/${proof.sessionId}/review`);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });
      await page.reload();
      await waitForE2EStores(page);
      await expect(page.getByTestId('post-battle-review-screen')).toBeVisible({
        timeout: 20_000,
      });

      const queuedAfterReload = await getContinuityProof(page);
      expect(queuedAfterReload.pendingBattleOutcomes).toContainEqual({
        matchId: proof.sessionId,
        contractId: missionId,
        scenarioId: encounterId,
      });

      await page.getByTestId('apply-outcome-cta').click();
      await page.waitForURL(
        new RegExp(
          `/gameplay/campaigns/${campaignId}\\?pendingBattle=${proof.sessionId}`,
        ),
        { timeout: 20_000 },
      );

      const applied = await getContinuityProof(page);
      expect(applied.pendingBattleOutcomes).not.toContainEqual(
        expect.objectContaining({ matchId: proof.sessionId }),
      );
      expect(applied.processedBattleIds).toContain(proof.sessionId);
    },
  );
});
