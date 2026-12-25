/**
 * Captured people on the days a Solo order takes: ransom offers arrive, stay
 * open until the player has seen them, and lapse as in any campaign.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { withSoloDatabase } from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  enrollSeededCompany,
  freshAccess,
  orderRows,
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { vaultSoloContracts } from '@/lib/campaign/battle/soloOperationReview';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';

import { recoverSoloCampaign } from '../../authority/soloRecovery';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

/** A lost contract, one captured enemy and one of ours in enemy hands. */
function enroll(
  mode: SoloMode,
  currentDate: string,
  edit: (saved: SerializedCampaignBody, captive: string) => object = () => ({}),
) {
  const access = freshAccess();
  enrollSeededCompany(access, mode, twoUnitCompany(), {
    currentDate: `${currentDate}T00:00:00.000Z`,
    rngSeed: 2,
  });
  saveProgress(access, (saved) => {
    const contract = vaultSoloContracts(saved)[0]!;
    const roster = saved.rosterProjection!;
    const captive = roster.pilots[0]!.pilotId;
    const taken = {
      faction: contract.targetId,
      capturedOn: currentDate,
      contractId: contract.id,
    };
    return {
      ...saved,
      missions: [
        ...saved.missions,
        [contract.id, { ...contract, status: MissionStatus.FAILED }],
      ],
      capturedPeople: [{ ...taken, pilotId: captive }],
      prisoners: [
        {
          ...taken,
          id: 'prisoner-1',
          name: 'Kai Ward',
          matchId: 'match',
          willingToDefect: false,
        },
      ],
      rosterProjection: {
        ...roster,
        // One pilot fewer leaves a unit without a crew, so a week's rest is offered.
        pilots: roster.pilots
          .slice(0, 1)
          .map((entry) => ({ ...entry, status: CampaignPilotStatus.MIA })),
      },
      ...edit(saved, captive),
    } as typeof saved;
  });
  return access;
}

const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;

function restAWeek(access: Access) {
  const desk = soloOperationDesk(access);
  const quote = desk.recovery!.find(
    ({ title }) => title === 'Rest for 7 days',
  )!;
  const accept = () =>
    recoverSoloCampaign(access, {
      kind: 'Recover',
      expected: desk.head,
      quoteId: quote.id,
    });
  accept();
  const after = soloOperationDesk(access);
  accept();
  expect(soloOperationDesk(access)).toEqual(after);
  return {
    quoted: quote.checks?.lines ?? [],
    notes: orderRows(after.transactions).at(-1)!.notes ?? [],
    desk: after,
  };
}

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('keeps the ransom offer the end of a contract brings', () => {
    const access = enroll(mode, '3025-01-06');
    const { quoted, notes, desk } = restAWeek(access);
    expect(quoted).toEqual([
      'What these days bring for captured people is decided when you accept.',
    ]);
    expect(notes).toEqual([
      expect.stringMatching(
        /^3025-01-06: A ransom of .* is offered for 1 prisoner\. Answer it on the campaign desk\.$/,
      ),
    ]);
    expect(desk.prisoners!.offer).toMatchObject({
      prisonerIds: ['prisoner-1'],
      offeredOn: '3025-01-06',
    });
    expect(desk.captured!.people).toHaveLength(1);
  });

  it('does not let an offer lapse before the player has seen it', () => {
    const access = enroll(mode, '3025-01-29');
    const unseen = restAWeek(access).desk.prisoners!;
    expect(unseen.offer).toMatchObject({ offeredOn: '3025-02-01' });
    saveProgress(access, (saved) => ({
      ...saved,
      currentDate: '3025-02-26T00:00:00.000Z',
    }));
    const { quoted, desk } = restAWeek(access);
    expect(quoted[0]).toContain('The open ransom offer lapses on 3025-03-01.');
    expect(desk.prisoners!.offer).toBeUndefined();
    expect(desk.prisoners!.prisoners).toHaveLength(1);
  });

  it('keeps an open offer for our own people', () => {
    const access = enroll(mode, '3025-01-06', (saved, captive) => ({
      // The enemy asks a ransom only while the contract runs.
      missions: [
        ...saved.missions,
        ...vaultSoloContracts(saved)
          .slice(0, 1)
          .map((one) => [one.id, { ...one, status: MissionStatus.ACTIVE }]),
      ],
      capturedRansomOffer: {
        pilotIds: [captive],
        amount: 250_000,
        offeredOn: '3025-01-01',
      },
    }));
    expect(restAWeek(access).desk.captured!.offer!.amount).toBe(250_000);
  });

  it('leaves captured people alone in a campaign from before', () => {
    const access = enroll(mode, '3025-01-06', ({ options }) => {
      const { soloDayCare: _care, ...before } = options;
      return { options: before };
    });
    const { prisoners } = body(access);
    const { quoted, desk } = restAWeek(access);
    expect(quoted).toEqual([]);
    expect(body(access).prisoners).toEqual(prisoners);
    expect(desk.prisoners!.offer).toBeUndefined();
  });
});
