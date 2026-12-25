/**
 * Captured people on the Solo desk: buying ours back, and ransom, release and
 * recruiting for the enemy's, each saved once.
 */
import type { IPrisoner } from '@/types/campaign/Prisoner';
import type { SoloHeldPeopleChoice } from '@/types/campaign/SoloHeldPeople';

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
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

import { decideSoloHeldPeople } from '../soloHeldPeople';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;

const prisoner = (id: string, extra: Partial<IPrisoner> = {}): IPrisoner => ({
  id,
  name: `Captive ${id}`,
  faction: 'Liao',
  gunnery: 4,
  piloting: 5,
  capturedOn: '3025-01-01',
  matchId: 'match',
  contractId: 'over',
  willingToDefect: false,
  ...extra,
});

/** The first pilot is in enemy hands after a contract that is over. */
function enroll(mode: 'snapshot' | 'journal', balance = 1_000_000) {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  const pilotId = soloOperationDesk(access).pilots[0].pilotId;
  saveProgress(access, (saved) => ({
    ...saved,
    finances: { ...saved.finances, balance },
    rosterProjection: {
      ...saved.rosterProjection!,
      pilots: saved.rosterProjection!.pilots.map((entry) =>
        entry.pilotId === pilotId
          ? { ...entry, status: CampaignPilotStatus.MIA }
          : entry,
      ),
    },
    capturedPeople: [
      {
        pilotId,
        faction: 'Liao',
        capturedOn: '3025-01-01',
        contractId: 'over',
      },
    ],
    prisoners: [
      prisoner('a'),
      prisoner('b', { willingToDefect: true }),
      prisoner('c'),
    ],
    prisonerRansomOffer: {
      prisonerIds: ['a'],
      amount: 5000,
      offeredOn: '3025-01-01',
    },
  }));
  return { access, pilotId };
}

function decide(
  access: Access,
  choice: SoloHeldPeopleChoice,
  expected = soloOperationDesk(access).head,
) {
  decideSoloHeldPeople(access, { kind: 'DecideHeldPeople', expected, choice });
}

/** Decides, and proves that the same request sent again changes nothing. */
function decideOnce(access: Access, choice: SoloHeldPeopleChoice) {
  const before = soloOperationDesk(access);
  decide(access, choice, before.head);
  restart();
  const after = soloOperationDesk(access);
  decide(access, choice, before.head);
  expect(soloOperationDesk(access)).toEqual(after);
  return { before, after };
}

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('buys back somebody whose contract is over, once', () => {
    const { access, pilotId } = enroll(mode);
    const [person] = soloOperationDesk(access).captured!.people;
    expect(person).toMatchObject({ pilotId, faction: 'Liao' });
    const { before, after } = decideOnce(access, { kind: 'BuyBack', pilotId });
    expect(person.buyBackPrice).toBeGreaterThan(0);
    expect(after.balance).toBe(before.balance - person.buyBackPrice!);
    expect(after.captured).toBeUndefined();
    expect(after.pilots[0].status).toBe(CampaignPilotStatus.Active);
  });

  it('pays the open offer for our people, once', () => {
    const raid = createContract({
      id: 'raid',
      name: 'Raid',
      employerId: 'Davion',
      targetId: 'Liao',
      status: MissionStatus.ACTIVE,
    });
    const { access, pilotId } = enroll(mode);
    saveProgress(access, (saved) => ({
      ...saved,
      missions: [...saved.missions, [raid.id, raid]],
      capturedPeople: saved.capturedPeople!.map((one) => ({
        ...one,
        contractId: raid.id,
      })),
      capturedRansomOffer: {
        pilotIds: [pilotId],
        amount: 70_000,
        offeredOn: '3025-01-01',
      },
    }));
    const { before, after } = decideOnce(access, { kind: 'PayRansom' });
    expect(before.captured!.offer!.amount).toBe(70_000);
    expect(after.balance).toBe(before.balance - 70_000);
    expect(after.captured).toBeUndefined();
  });

  it('accepts the ransom for prisoners, once', () => {
    const { access } = enroll(mode);
    const { before, after } = decideOnce(access, {
      kind: 'AcceptRansom',
      offeredOn: '3025-01-01',
    });
    expect(after.balance).toBe(before.balance + 5000);
    expect(after.prisoners!.offer).toBeUndefined();
    expect(after.prisoners!.prisoners.map(({ id }) => id)).toEqual(['b', 'c']);
  });

  it('releases a prisoner and recruits a willing one with a pilot record', () => {
    const { access } = enroll(mode);
    decideOnce(access, { kind: 'Release', prisonerId: 'c' });
    const { before, after } = decideOnce(access, {
      kind: 'Recruit',
      prisonerId: 'b',
    });
    expect(after.balance).toBe(before.balance);
    expect(after.prisoners!.prisoners.map(({ id }) => id)).toEqual(['a']);
    const recruit = after.pilots.at(-1)!;
    expect(recruit.pilotName).toBe('Captive b');
    expect(getPilotRepository().getById(recruit.pilotId)?.skills).toMatchObject(
      { gunnery: 4, piloting: 5 },
    );
  });

  it('takes only the same choice for one already saved', () => {
    const { access, pilotId } = enroll(mode);
    decide(access, { kind: 'BuyBack', pilotId });
    decide(access, { kind: 'Recruit', prisonerId: 'b' });
    const saved = body(access);
    const refused = (choice: SoloHeldPeopleChoice, reason: string) =>
      expect(() => decide(access, choice)).toThrow(reason);
    refused({ kind: 'PayRansom' }, 'no such offer');
    refused(
      { kind: 'BuyBack', pilotId: pilotId.slice(0, -1) },
      'no such offer',
    );
    refused({ kind: 'Release', prisonerId: 'b' }, 'no longer held');
    expect(body(access)).toEqual(saved);
  });

  it('refuses what the rules refuse and writes nothing', () => {
    const { access, pilotId } = enroll(mode, 1);
    const before = soloOperationDesk(access);
    const refused = (choice: SoloHeldPeopleChoice, reason: string) =>
      expect(() => decide(access, choice)).toThrow(reason);
    refused({ kind: 'BuyBack', pilotId }, 'not have the money');
    refused({ kind: 'PayRansom' }, 'no such offer');
    refused({ kind: 'Recruit', prisonerId: 'a' }, 'not willing to join');
    expect(soloOperationDesk(access)).toEqual(before);

    prepareSoloOperation(access, {
      ...operationSettings,
      commandId: 'open',
      expected: before.head,
      offerId: before.offers[0].id,
      forceId: before.forces[0].id,
    });
    const staged = body(access);
    refused({ kind: 'Recruit', prisonerId: 'b' }, '');
    expect(body(access)).toEqual(staged);
    expect(soloOperationDesk(access)).not.toHaveProperty('prisoners');
  });
});
