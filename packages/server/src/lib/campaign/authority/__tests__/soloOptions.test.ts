/**
 * The owner turning Advanced Medical and fatigue on and off between missions,
 * across a restart and refused proposals.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import { executeSoloRequest } from '@/api-routes/soloCampaignCommands';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  restart,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { soloCommandSchema } from '@/lib/campaign/battle/soloCommand';
import {
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { soloOptionsSchema } from '@/types/campaign/SoloOptions';

import { setSoloOptions } from '../soloOptions';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

const both = {
  medicalSystem: MedicalSystem.ADVANCED,
  useFatigue: true,
} as const;

function enroll(mode: SoloMode, access: Access = freshAccess()) {
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  return { access, desk: soloOperationDesk(access) };
}

it('accepts only the two options', () => {
  const valid = {
    kind: 'SetOptions',
    expected: { kind: 'snapshot', version: 1 },
    ...both,
  };
  expect(soloOptionsSchema.parse(valid)).toEqual(valid);
  for (const bad of [
    { ...valid, healingRateMultiplier: 10 },
    { ...valid, options: { startingFunds: 1 } },
    { ...valid, medicalSystem: 'alternate' },
    { ...valid, useFatigue: 'yes' },
    { ...valid, expected: undefined },
  ])
    expect(soloOptionsSchema.safeParse(bad).success).toBe(false);
});

it('is one of the owner commands and answers with the changed desk', async () => {
  const { access, desk } = enroll('snapshot');
  const command = soloCommandSchema.parse({
    kind: 'SetOptions',
    expected: desk.head,
    ...both,
  });
  if (command.kind !== 'SetOptions') throw new Error('Wrong command');
  expect(await executeSoloRequest(access, command)).toMatchObject({
    desk: { options: both },
  });
});

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('saves both options through a restart, repeats harmlessly and turns them off', () => {
    const { access, desk } = enroll(mode);
    expect(desk.options).toEqual({
      medicalSystem: MedicalSystem.STANDARD,
      useFatigue: false,
    });
    const command = {
      kind: 'SetOptions',
      expected: desk.head,
      ...both,
    } as const;
    setSoloOptions(access, command);
    restart();
    const set = soloOperationDesk(access);
    expect(set.options).toEqual(both);
    expect(set.head).not.toEqual(desk.head);
    expect(set.balance).toBe(desk.balance);
    expect(set.pilots).toEqual(desk.pilots);
    expect(set.currentDate).toBe(desk.currentDate);
    // A retry after a lost reply is already satisfied and writes nothing.
    setSoloOptions(access, command);
    expect(soloOperationDesk(access)).toEqual(set);

    setSoloOptions(access, {
      kind: 'SetOptions',
      expected: set.head,
      medicalSystem: MedicalSystem.STANDARD,
      useFatigue: false,
    });
    restart();
    expect(soloOperationDesk(access).options).toEqual(desk.options);
  });

  it('refuses another owner, a stale head, a failed write and an open deployment', () => {
    const { access, desk } = enroll(mode);
    const other = enroll(mode, freshAccess('other-company'));
    const propose = (expected = desk.head, change: object = both) =>
      setSoloOptions(access, { kind: 'SetOptions', expected, ...change });
    const unchanged = () => expect(soloOperationDesk(access)).toEqual(desk);

    expect(() =>
      setSoloOptions(
        { ...access, credential: other.access.credential },
        { kind: 'SetOptions', expected: desk.head, ...both },
      ),
    ).toThrow();
    unchanged();

    const db = soloDatabase();
    db.exec(
      mode === 'snapshot'
        ? "CREATE TEMP TRIGGER fail_options BEFORE INSERT ON campaigns BEGIN SELECT RAISE(ABORT,'options interrupted'); END"
        : "CREATE TEMP TRIGGER fail_options BEFORE INSERT ON event_journal_events BEGIN SELECT RAISE(ABORT,'options interrupted'); END",
    );
    expect(() => propose()).toThrow(/interrupted/);
    db.exec('DROP TRIGGER fail_options');
    unchanged();

    propose();
    expect(() => propose(desk.head, { ...both, useFatigue: false })).toThrow(
      /changed/i,
    );
    const set = soloOperationDesk(access);
    expect(set.options).toEqual(both);

    prepareSoloOperation(access, {
      ...operationSettings,
      commandId: 'pending',
      expected: set.head,
      offerId: set.offers[0].id,
      forceId: set.forces[0].id,
    });
    const staged = soloOperationDesk(access);
    expect(staged.options).toBeUndefined();
    expect(() => propose(staged.head, { ...both, useFatigue: false })).toThrow(
      /pending/i,
    );
    expect(readSoloSource(db, access).record.body.options.useFatigue).toBe(
      true,
    );
  });

  it('opens and changes a campaign saved without a fatigue option', () => {
    const { access } = enroll(mode);
    const source = readSoloSource(soloDatabase(), access);
    expect(source.record.body.options.useFatigue ?? false).toBe(false);
    expect(soloOperationDesk(access).options?.useFatigue).toBe(false);
  });
});
