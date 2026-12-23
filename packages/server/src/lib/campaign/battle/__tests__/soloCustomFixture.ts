/**
 * A saved custom BattleMech in the production library, enrolled through the
 * wizard's server enrollment with only the campaign date and seed pinned.
 * @spec openspec/specs/unit-entity-model/spec.md
 * @spec openspec/specs/custom-unit-combat/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import {
  type AssignedConstruction,
  adaptAssignedConstruction,
} from '@/engine/adapters/adaptAssignedDesign';
import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { resolveAssignedConstruction } from '@/services/campaignPersistence/resolveAssignedConstruction';
import { listServerCustomCombatRefs } from '@/services/units/serverCustomCombatDefinition';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';
import {
  soloEnrollmentSchema,
  type SoloEnrollment,
} from '@/types/campaign/SoloEnrollment';

import type { ICampaignBattle } from '../campaignBattle';

import hunchback from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json';
import { inSoloDatabase, restart } from './soloFixture';
import { twoUnitCompany } from './soloOperationsFixture';

export const CUSTOM_CHASSIS = 'Hunchback';
export const CUSTOM_VARIANT = 'HBK-4G Bulwark';
export const CUSTOM_NAME = `${CUSTOM_CHASSIS} ${CUSTOM_VARIANT}`;

/**
 * The stock Hunchback with most rear torso armor moved to the front, at the
 * same total. The library edit later strips the left arm, so each revision
 * has its own limits.
 */
export function bulwarkPayload(leftArm = 16): Record<string, unknown> {
  const { allocation } = hunchback.armor;
  return {
    ...hunchback,
    id: 'hunchback-bulwark-editor-tab',
    model: CUSTOM_VARIANT,
    armor: {
      ...hunchback.armor,
      allocation: {
        ...allocation,
        LEFT_ARM: leftArm,
        LEFT_TORSO: { front: 22, rear: 2 },
        RIGHT_TORSO: { front: 22, rear: 2 },
        CENTER_TORSO: { front: 28, rear: 3 },
      },
    },
  };
}

/** Reopen the stores after a process restart, including the unit library. */
export function restartWithLibrary(): void {
  restart();
  resetUnitRepository();
  resetVersionRepository();
}

/** Save the design to the production library as revision 1. */
export function saveBulwark(): string {
  const created = getUnitRepository().create({
    chassis: CUSTOM_CHASSIS,
    variant: CUSTOM_VARIANT,
    data: bulwarkPayload(),
  });
  if (!created.success || !created.data) throw new Error('Library save failed');
  expect(created.data.version).toBe(1);
  return created.data.id;
}

/** The owner's independent library edit: revision 2 with a stripped arm. */
export function editBulwark(designId: string): void {
  const updated = getUnitRepository().update(designId, {
    baseVersion: 1,
    data: bulwarkPayload(8),
  });
  if (!updated.success) throw new Error('Library edit failed');
  expect(updated.data?.version).toBe(2);
}

/** Everything the library stores for one design. */
export function librarySnapshot(designId: string) {
  const versions = getVersionRepository();
  const history = versions.getVersionHistory(designId);
  return {
    record: getUnitRepository().getById(designId),
    history,
    revisions: [...history]
      .map((entry) => entry.version)
      .sort((a, b) => a - b)
      .map((version) => versions.getVersion(designId, version)),
    combatRefs: listServerCustomCombatRefs(),
  };
}

/** Construction limits of one saved revision, read the way enrollment reads it. */
export function revisionLimits(designId: string, sourceVersion: number) {
  const data = resolveAssignedConstruction(soloDatabase(), {
    unitRef: designId,
    unitSource: 'custom',
    sourceVersion,
  });
  if (data === null) throw new Error(`Missing revision ${sourceVersion}`);
  const adapted = adaptAssignedConstruction(designId, {
    unitSource: 'custom',
    design: JSON.parse(data),
  } as AssignedConstruction);
  return unitMaxStateFromAdapted('alpha', adapted);
}

/** The wizard's company with the custom design as `alpha`. */
export function customCompany(designId: string): SoloEnrollment {
  const company = twoUnitCompany();
  const [alpha, bravo] = company.selectedUnits;
  return soloEnrollmentSchema.parse({
    ...company,
    selectedUnits: [
      {
        ...alpha,
        unitRef: designId,
        unitSource: 'custom',
        sourceVersion: 1,
        name: CUSTOM_NAME,
        tonnage: hunchback.tonnage,
      },
      { ...bravo, unitRef: 'atlas-as7-d', name: 'Atlas AS7-D', tonnage: 100 },
    ],
  });
}

interface ICustomPlay {
  readonly battle: ICampaignBattle;
  readonly designId: string;
}

/** The library assigns a fresh id per database, so compare with it masked. */
function masked({ battle, designId }: ICustomPlay) {
  return JSON.parse(
    JSON.stringify({
      seed: battle.session.config.seed,
      commands: battle.commands,
      diceState: battle.diceState,
      events: battle.session.events.map((event) => event.type),
    })
      .split(designId)
      .join('CUSTOM-DESIGN'),
  );
}

/** Snapshot and journal storage must play the same custom battle. */
export async function expectSameCustomPlay(
  scenario: (mode: SoloMode) => Promise<ICustomPlay>,
): Promise<void> {
  const run = (mode: SoloMode) =>
    inSoloDatabase(() => {
      restartWithLibrary();
      return scenario(mode);
    });
  const snapshot = await run('snapshot');
  const journal = await run('journal');
  expect(masked(journal)).toEqual(masked(snapshot));
}
