/**
 * TEST-ONLY. Writes a representative older campaign save into an isolated
 * Phase 4 workspace, for the converted-copy fixture in `convertedSoloCopy.ts`.
 *
 * The file is a schema-1 envelope: exactly the six keys the pre-D2 writer
 * emitted (`buildSerializedCampaign` before beb42450e, 2026-08-23), with a
 * body limited to the fields that writer's `SerializedCampaignBody` declared.
 * The roster projection existed in that schema (21606acea, 2026-06-29), and
 * the roster-unit and combat-condition shapes are unchanged since. The body
 * values come from the checked campaign builders and serializer. Nested option
 * defaults come from this build, so the save represents the old envelope and
 * field set, not a byte image of a file written in August 2026.
 *
 * The save predates battle rule selection: it has no `houseRules`.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';
import type { SerializedCampaignRosterState } from '@/types/campaign/SerializedCampaign';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { PilotType } from '@/types/pilot';

import type { IIsolatedWorkspace } from './convertedSoloCopy';

/** Top-level keys of the schema-1 envelope writer (git show beb42450e^). */
export const SCHEMA_1_ENVELOPE_KEYS = Object.freeze([
  'schemaVersion',
  'campaignId',
  'savedAt',
  'originDeviceId',
  'version',
  'body',
] as const);

/** `SerializedCampaignBody` fields declared at beb42450e^. No `houseRules`. */
export const SCHEMA_1_BODY_KEYS: ReadonlySet<string> = new Set([
  'id',
  'name',
  'currentDate',
  'factionId',
  'forces',
  'rootForceId',
  'missions',
  'finances',
  'factionStandings',
  'shoppingList',
  'options',
  'campaignType',
  'activePreset',
  'campaignStartDate',
  'description',
  'iconUrl',
  'createdAt',
  'updatedAt',
  'unitCombatStates',
  'partsInventory',
  'repairQueue',
  'unitMaxStates',
  'salvageAllocations',
  'salvageReports',
  'pendingBattleOutcomes',
  'processedBattleIds',
  'gmInterventionEvents',
  'timeCascadeEvents',
  'recentlyAppliedOutcomes',
  'dailyBattleAudit',
  'loans',
  'rngSeed',
  'combatTeams',
  'refitOrders',
  'unitConfigurations',
  'unitPrestige',
  'moraleState',
  'moraleTransitions',
  'currentSystemId',
  'coopSession',
  'personnelMarket',
  'contractMarket',
  'activeContract',
  'unitMarket',
  'rosterProjection',
]);

/** The fixed facts of the generated save. Pilot ids come from the vault. */
export const OLDER_CAMPAIGN = Object.freeze({
  campaignId: 'older-kell-ridge-company',
  name: 'Kell Ridge Company',
  originDeviceId: 'older-browser-device-7f3a',
  savedAt: '2026-08-14T19:22:05.000Z',
  createdAt: '2026-07-02T09:00:00.000Z',
  rootForceId: 'older-command-lance',
  completedContractId: 'older-contract-garrison',
  activeContract: Object.freeze({
    missionId: 'older-contract-raid',
    scenarioId: 'older-scenario-ridge',
  }),
  roster: Object.freeze([
    Object.freeze({
      unitId: 'older-unit-catapult',
      unitRef: 'catapult-cplt-c1',
      pilotName: 'Ilse Varga',
      pilotWounds: 1,
      gunnery: 3,
      piloting: 4,
    }),
    Object.freeze({
      unitId: 'older-unit-awesome',
      unitRef: 'awesome-aws-8q',
      pilotName: 'Tomas Reyes',
      pilotWounds: 0,
      gunnery: 4,
      piloting: 5,
    }),
  ]),
  priorMatchId: 'older-match-0001',
});

export interface IOlderCampaignInput {
  readonly path: string;
  readonly sha256: string;
  readonly campaignId: string;
  readonly pilotIds: readonly string[];
}

const at = (date: string) => new Date(`${date}T00:00:00.000Z`);

function design(unitRef: string) {
  const definition = getNodeCanonicalUnitService().getByIdSync(unitRef, {
    strict: true,
  });
  if (!definition) throw new Error(`Canonical design ${unitRef} is missing`);
  return { definition, adapted: adaptUnitFromData(definition) };
}

/** Register the old company's pilots in this workspace's vault. */
function registerVaultPilots(): string[] {
  return OLDER_CAMPAIGN.roster.map(({ pilotName, gunnery, piloting }) => {
    const created = getPilotRepository().create({
      identity: { name: pilotName },
      type: PilotType.Persistent,
      skills: { gunnery, piloting },
      startingXp: 3,
      rank: 'MechWarrior',
    });
    if (!created.success || !created.id)
      throw new Error(created.error ?? 'Pilot vault registration failed');
    return created.id;
  });
}

function olderCampaign(pilotIds: readonly string[]) {
  const { campaignId, roster, createdAt } = OLDER_CAMPAIGN;
  const designs = roster.map((unit) => ({ unit, ...design(unit.unitRef) }));
  const maxStates = designs.map(({ unit, adapted }) =>
    unitMaxStateFromAdapted(unit.unitId, adapted),
  );
  // The catapult fought once: torn armor and partly spent bins.
  const [catapult] = maxStates;
  const bins = Object.entries(catapult.maxAmmoPerBin);
  if (!bins.length) throw new Error('Expected a unit with ammunition bins');
  const damaged = createInitialCombatState({
    unitId: catapult.unitId,
    armorPerLocation: {
      ...catapult.maxArmorPerLocation,
      head: catapult.maxArmorPerLocation.head - 4,
      left_torso: catapult.maxArmorPerLocation.left_torso - 7,
    },
    structurePerLocation: catapult.maxStructurePerLocation,
    ammoPerBin: Object.fromEntries(
      bins.map(([bin, max], index) => [bin, index ? max - 5 : max - 2]),
    ),
  });
  const force: IForce = {
    id: OLDER_CAMPAIGN.rootForceId,
    name: 'Command Lance',
    parentForceId: undefined,
    subForceIds: [],
    unitIds: roster.map((unit) => unit.unitId),
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt,
    updatedAt: createdAt,
  };
  const contract = (
    id: string,
    name: string,
    status: MissionStatus,
    scenarioIds: string[],
  ) => ({
    ...createContract({
      id,
      name,
      employerId: 'house-marik',
      targetId: 'pirates',
      systemId: 'hesperus-ii',
      status,
      scenarioIds,
      startDate: '3025-06-01',
      endDate: '3025-12-01',
    }),
    createdAt,
    updatedAt: createdAt,
  });
  const base = createCampaign(OLDER_CAMPAIGN.name, 'mercenary');
  const campaign: ICampaign = {
    ...base,
    id: campaignId,
    rootForceId: force.id,
    description: 'Saved in the browser before battle rule selection existed.',
    createdAt,
    updatedAt: OLDER_CAMPAIGN.savedAt,
    currentDate: at('3025-08-02'),
    campaignStartDate: at('3025-06-01'),
    forces: new Map([[force.id, force]]),
    missions: new Map([
      [
        OLDER_CAMPAIGN.completedContractId,
        contract(
          OLDER_CAMPAIGN.completedContractId,
          'Garrison sweep',
          MissionStatus.SUCCESS,
          [],
        ),
      ],
      [
        OLDER_CAMPAIGN.activeContract.missionId,
        contract(
          OLDER_CAMPAIGN.activeContract.missionId,
          'Ridge raid',
          MissionStatus.ACTIVE,
          [OLDER_CAMPAIGN.activeContract.scenarioId, 'older-scenario-pass'],
        ),
      ],
    ]),
    finances: {
      transactions: [
        {
          id: 'older-txn-advance',
          type: TransactionType.Income,
          amount: new Money(450000),
          date: at('3025-06-02'),
          description: 'Garrison contract advance',
        },
        {
          id: 'older-txn-repairs',
          type: TransactionType.Expense,
          amount: new Money(85000),
          date: at('3025-07-20'),
          description: 'Field repairs after the garrison sweep',
        },
      ],
      balance: new Money(365000),
    },
    factionStandings: {},
    unitCombatStates: { [damaged.unitId]: damaged },
    unitMaxStates: Object.fromEntries(
      maxStates.map((state) => [state.unitId, state]),
    ),
    processedBattleIds: [OLDER_CAMPAIGN.priorMatchId],
    rngSeed: 3025,
  };
  const rosterProjection: SerializedCampaignRosterState = {
    campaignId,
    units: designs.map(({ unit, definition }, index) => ({
      unitId: unit.unitId,
      unitRef: unit.unitRef,
      unitSource: 'canonical',
      unitName: definition.chassis,
      chassisVariant: definition.variant,
      pilotId: pilotIds[index],
      readiness: index === 0 ? 'Damaged' : 'Ready',
    })),
    pilots: roster.map((unit, index) => ({
      pilotId: pilotIds[index],
      pilotName: unit.pilotName,
      status: CampaignPilotStatus.Active,
      wounds: unit.pilotWounds,
      recoveryTime: 0,
      xp: 3,
      campaignXpEarned: 3,
      campaignKills: index === 0 ? 1 : 0,
      campaignMissions: 1,
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 0,
      hireDate: createdAt,
      assignedUnitId: unit.unitId,
      unitRef: unit.unitRef,
    })),
    missions: [
      {
        id: 'older-mission-record-1',
        missionNumber: 1,
        name: 'Garrison sweep',
        result: 'victory',
        gameSessionId: OLDER_CAMPAIGN.priorMatchId,
        campaignId,
        deployedUnitIds: roster.map((unit) => unit.unitId),
        completedAt: '2026-08-10T21:40:00.000Z',
        turnsPlayed: 9,
      },
    ],
    activeMissionId: null,
    missionCount: 1,
  };
  return { campaign, rosterProjection };
}

/** Keep only schema-1 body fields. A defined later field is never dropped silently. */
function schema1Body(body: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined) continue;
    if (!SCHEMA_1_BODY_KEYS.has(key))
      throw new Error(`The serializer produced a later field: ${key}`);
    kept[key] = value;
  }
  return kept;
}

const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

/**
 * Write the older save once per workspace. A repeat returns the same file and
 * registers no further pilots. The file is created exclusively and never
 * rewritten.
 */
export function writeOlderCampaignInput(
  workspace: IIsolatedWorkspace,
): IOlderCampaignInput {
  const { campaignId } = OLDER_CAMPAIGN;
  const folder = join(workspace.dir, 'older-input');
  const path = join(folder, `${campaignId}.schema1.json`);
  if (existsSync(path)) {
    const bytes = readFileSync(path);
    const saved = JSON.parse(bytes.toString('utf8')) as {
      body: { rosterProjection: SerializedCampaignRosterState };
    };
    const pilotIds = saved.body.rosterProjection.units.map(
      (unit) => unit.pilotId!,
    );
    if (!pilotIds.every((id) => getPilotRepository().exists(id)))
      throw new Error('The saved older input names pilots outside this vault');
    return { path, sha256: digest(bytes), campaignId, pilotIds };
  }
  // A failed write rolls back the pilots, so a retry registers no duplicates.
  return getSQLiteService()
    .getDatabase()
    .transaction(() => {
      const pilotIds = registerVaultPilots();
      const { campaign, rosterProjection } = olderCampaign(pilotIds);
      const current = buildSerializedCampaign(
        campaign,
        OLDER_CAMPAIGN.originDeviceId,
        0,
        rosterProjection,
      );
      const envelope = {
        schemaVersion: 1,
        campaignId,
        savedAt: OLDER_CAMPAIGN.savedAt,
        originDeviceId: OLDER_CAMPAIGN.originDeviceId,
        version: 0,
        body: schema1Body({ ...current.body }),
      };
      const bytes = Buffer.from(
        JSON.stringify(envelope, null, 2) + '\n',
        'utf8',
      );
      mkdirSync(folder, { recursive: true });
      writeFileSync(path, bytes, { flag: 'wx' });
      return { path, sha256: digest(bytes), campaignId, pilotIds };
    })
    .immediate();
}
