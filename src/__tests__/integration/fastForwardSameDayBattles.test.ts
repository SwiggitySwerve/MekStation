/**
 * Two battles on one day for one team: the second starts from the condition
 * the first one left, whoever can no longer deploy stays home, and a battle
 * nobody can deploy to is reported instead of fought.
 */
import type { FastForwardBattleRunner } from '@/lib/campaign/fastForward/fastForwardBattleRunner';
import type { ICampaignWithBridgeState } from '@/lib/campaign/processors/scenarioEncounterBridgeProcessor';
import type { ICampaign } from '@/types/campaign/Campaign';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { establishFastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardBattleRules';
import { fastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardCampaign';
import { createFastForwardCombatRunner } from '@/lib/campaign/fastForward/fastForwardCombatRunner';
import { buildFastForwardFixture } from '@/lib/campaign/fastForward/fastForwardFixture';
import { initializeInProcessApiDatabase } from '@/lib/campaign/fastForward/inProcessApiRouter';
import { selectUnitReadiness } from '@/lib/campaign/readiness/selectUnitReadiness';
import { prepareCampaignUnitMaxStates } from '@/stores/campaign/campaignUnitMaxStates';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { GameSide } from '@/types/gameplay';

import { liveCampaignStores } from './fastForwardCampaignStores';
import { makeAdaptedUnit, resetWorld } from './fastForwardTestSupport';

jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(),
}));

const adaptUnitMock = adaptUnit as jest.MockedFunction<typeof adaptUnit>;
const campaignStore = useCampaignStore;
const LOCUST = 'locust-lct-1v';

/** What the campaign looked like when one battle was offered to the runner. */
interface OfferedBattle {
  readonly teamId: string;
  readonly contractId: string;
  readonly waitingResults: number;
  readonly fit: readonly string[];
  readonly fought: readonly string[] | null;
}

/** The live campaign, which every run here has loaded. */
function liveCampaign(): ICampaignWithBridgeState {
  const campaign = campaignStore().getState().getCampaign();
  if (!campaign) throw new Error('no campaign in the store');
  return campaign as ICampaignWithBridgeState;
}

/** The team's units the ordinary launch check would let deploy now. */
function fitUnits(teamId: string): readonly string[] {
  const campaign = liveCampaign();
  const { units, pilots } = useCampaignRosterStore.getState();
  const members = campaign.forces.get(teamId)?.unitIds ?? [];
  return units
    .filter((unit) => members.includes(unit.unitId))
    .filter(
      (unit) =>
        selectUnitReadiness({ unit, campaign, pilots }).status !== 'blocked',
    )
    .map((unit) => unit.unitId);
}

/** The real runner, noting for each battle who was fit and who fought. */
function observingRunner(sink: OfferedBattle[]): FastForwardBattleRunner {
  const fight = createFastForwardCombatRunner({ stores: liveCampaignStores });
  return async (handoff) => {
    const teamId =
      liveCampaign().bridgedEncounters?.[handoff.scenarioId]?.playerForce
        ?.forceId ?? '';
    const before = {
      teamId,
      contractId: handoff.contractId,
      waitingResults: campaignStore().getState().getPendingOutcomeCount(),
      fit: fitUnits(teamId),
    };
    try {
      const result = await fight(handoff);
      const manifest =
        liveCampaign().battleUnitManifests?.[result?.matchId ?? ''];
      const fought = Object.values(manifest?.units ?? {}).flatMap((entry) =>
        'rosterUnitId' in entry ? [entry.rosterUnitId] : [],
      );
      sink.push({ ...before, fought });
      return result;
    } catch (error) {
      sink.push({ ...before, fought: null });
      throw error;
    }
  };
}

/** The fixture's campaign with one team of all four units, or one unit each. */
function buildCampaign(options: {
  readonly seed: number;
  readonly teams: number;
  readonly contracts: number;
}): ICampaign {
  const { campaign, contractId, combatTeamForceIds } = buildFastForwardFixture({
    useRoleBasedSalaries: false,
    combatTeamCount: options.teams,
    rngSeed: options.seed * 7919,
  });
  const contract = campaign.missions.get(contractId);
  if (!contract) throw new Error('the fixture has no contract');
  const missions = new Map([[contractId, contract]]);
  for (let index = 2; index <= options.contracts; index += 1) {
    const id = `contract-${index}`;
    missions.set(id, { ...contract, id, name: `Contract ${index}` });
  }
  if (options.teams > 1) return { ...campaign, missions };
  const teamId = combatTeamForceIds[0];
  const team = campaign.forces.get(teamId);
  if (!team) throw new Error('the fixture has no team');
  const unitIds = useCampaignRosterStore.getState().units.map((u) => u.unitId);
  return {
    ...campaign,
    missions,
    forces: new Map([[teamId, { ...team, unitIds }]]),
  };
}

/** One fast-forward day with real battles, and what each battle met. */
async function runOneDay(campaign: ICampaign) {
  establishFastForwardCampaign(campaign);
  const unitMaxStates = await prepareCampaignUnitMaxStates(
    useCampaignRosterStore.getState().units,
    undefined,
  );
  const offered: OfferedBattle[] = [];
  const report = await fastForwardCampaign(
    { ...campaign, unitMaxStates: unitMaxStates ?? {} },
    { days: 1, runBridgedScenario: observingRunner(offered) },
  );
  return { offered, report };
}

/** Marks the pilots of the given roster units as killed. */
function killPilotsOf(unitIndexes: readonly number[]): void {
  const { units, pilots } = useCampaignRosterStore.getState();
  const dead = new Set(unitIndexes.map((index) => units[index].pilotId));
  useCampaignRosterStore.setState({
    pilots: pilots.map((pilot) =>
      dead.has(pilot.pilotId)
        ? { ...pilot, status: CampaignPilotStatus.KIA }
        : pilot,
    ),
  });
}

/**
 * Settles who comes home fit, whatever enemy is drawn: nobody moves, and the
 * enemy is unarmed, has one point in each place and is shot from afar. The
 * Locust has no head from the start. The launch check learns that only from
 * the record the battle leaves, so it can go out once.
 */
function onlyTheLocustComesHomeUnfit(): void {
  adaptUnitMock.mockImplementation(async (unitRef, options) => {
    const side = options?.side ?? GameSide.Player;
    const unit = makeAdaptedUnit(unitRef, side);
    if (!unit) return null;
    const still = { ...unit, walkMP: 0, runMP: 0 };
    if (side === GameSide.Player)
      return {
        ...still,
        structure:
          unitRef === LOCUST ? { ...unit.structure, head: 0 } : unit.structure,
        weapons: unit.weapons.map((weapon) => ({
          ...weapon,
          shortRange: 90,
          mediumRange: 91,
          longRange: 92,
        })),
      };
    const every = (sheet: Record<string, number>, points: number) =>
      Object.fromEntries(Object.keys(sheet).map((place) => [place, points]));
    const structure = every(unit.structure, 1);
    return {
      ...still,
      weapons: [],
      armor: every(unit.armor, 0),
      structure,
      startingInternalStructure: structure,
    };
  });
}

/** Clears every store and the database, and answers unit lookups. */
function primeWorld(): void {
  resetWorld();
  localStorage.clear();
  initializeInProcessApiDatabase();
  adaptUnitMock.mockImplementation(async (unitRef, options) =>
    makeAdaptedUnit(unitRef, options?.side ?? GameSide.Player),
  );
}

describe('fast-forward battles on one day', () => {
  beforeEach(primeWorld);

  afterEach(() => {
    resetWorld();
    adaptUnitMock.mockReset();
  });

  it("starts a team's second battle from the first one's result", async () => {
    onlyTheLocustComesHomeUnfit();
    const campaign = buildCampaign({ seed: 7, teams: 1, contracts: 2 });
    const { offered, report } = await runOneDay(campaign);
    expect(offered).toHaveLength(2);
    const second = offered[1];
    expect(second.waitingResults).toBe(0);
    expect(second.fit.length).toBeGreaterThan(0);
    expect(second.fit.length).toBeLessThan(offered[0].fit.length);
    expect(second.fought).toEqual(second.fit);
    expect(report.outcomesApplied).toBe(report.battles.length);
  });

  it('keeps results of other teams waiting until the next day', async () => {
    const { offered } = await runOneDay(
      buildCampaign({ seed: 5, teams: 2, contracts: 1 }),
    );
    expect(offered.length).toBeGreaterThan(1);
    expect(new Set(offered.map((battle) => battle.teamId)).size).toBe(
      offered.length,
    );
    expect(offered.map((battle) => battle.waitingResults)).toEqual(
      offered.map((_, index) => index),
    );
  });

  it('leaves behind whoever cannot deploy and sends the rest', async () => {
    const campaign = buildCampaign({ seed: 3, teams: 1, contracts: 1 });
    killPilotsOf([0, 2]);
    const { offered } = await runOneDay(campaign);
    expect(offered[0].fought).toEqual(['ff-roster-unit-2', 'ff-roster-unit-4']);
  });

  it('reports a battle nobody can deploy to and keeps its contract open', async () => {
    const campaign = buildCampaign({ seed: 3, teams: 1, contracts: 2 });
    killPilotsOf([0, 1, 2, 3]);
    const { offered, report } = await runOneDay(campaign);

    expect(offered.length).toBeGreaterThan(0);
    expect(report.battles).toEqual([]);
    const names = offered.map(
      ({ contractId }) => campaign.missions.get(contractId)?.name,
    );
    expect(report.dayReports[0].battlesNotFought).toEqual(
      names.map(
        (name) =>
          `Nobody in Fixture Patrol Team 1 could deploy, so the battle for ${name} was not fought and the contract stays open.`,
      ),
    );
    for (const { contractId } of offered)
      expect(liveCampaign().missions.get(contractId)?.status).toBe(
        MissionStatus.ACTIVE,
      );
  });
});
