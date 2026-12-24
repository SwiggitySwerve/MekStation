/**
 * Hiring on the Solo desk: the campaign's own market, one payment for each
 * recruit, and a way out for a company with no pilot left.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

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
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  MarketExperienceLevel,
  PersonnelMarketStyle,
} from '@/types/campaign/markets/marketTypes';

import { assignSoloPilot } from '../soloAssignment';
import { hireSoloRecruit } from '../soloHiring';
import { recoverSoloCampaign } from '../soloRecovery';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

const pilotOffer: IPersonnelMarketOffer = {
  id: 'offer-mw',
  name: 'Kai Ward',
  role: CampaignPersonnelRole.PILOT,
  experienceLevel: MarketExperienceLevel.VETERAN,
  skills: { gunnery: 3, piloting: 3 },
  hireCost: 100_000,
  expirationDate: '3999-01-01',
};
const doctorOffer: IPersonnelMarketOffer = {
  ...pilotOffer,
  id: 'offer-doc',
  name: 'Ana Sortek',
  role: CampaignPersonnelRole.DOCTOR,
  skills: { technician: 3 },
};

function enroll(mode: SoloMode): Access {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  return access;
}

const offer = (access: Access, ...offers: IPersonnelMarketOffer[]) =>
  saveProgress(access, (body) => ({ ...body, personnelMarket: offers }));

function hire(
  access: Access,
  offerId: string,
  expected = soloOperationDesk(access).head,
) {
  hireSoloRecruit(access, { kind: 'Hire', expected, offerId });
}

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('takes the fee once and seats the recruit with the skills of the offer', () => {
    const access = enroll(mode);
    offer(access, pilotOffer);
    const before = soloOperationDesk(access);
    hire(access, pilotOffer.id);
    const hired = soloOperationDesk(access);
    expect(hired.balance).toBe(before.balance - pilotOffer.hireCost);
    expect(hired.hiring).toEqual([]);
    expect(hired.pilots.at(-1)).toMatchObject({
      pilotId: 'hired-offer-mw',
      pilotName: 'Kai Ward',
    });
    expect(getPilotRepository().getById('hired-offer-mw')).toMatchObject({
      name: 'Kai Ward',
      skills: { gunnery: 3, piloting: 3 },
    });

    restart();
    // The reply was lost: the same proposal, with the old head, changes nothing.
    hire(access, pilotOffer.id, before.head);
    expect(soloOperationDesk(access)).toEqual(hired);

    assignSoloPilot(access, {
      kind: 'AssignPilot',
      expected: hired.head,
      unitId: 'alpha',
      pilotId: 'hired-offer-mw',
    });
    expect(
      soloOperationDesk(access).units.find((u) => u.unit.unitId === 'alpha'),
    ).toMatchObject({ unit: { pilotId: 'hired-offer-mw' } });
  });

  it('refuses what the market refuses and writes nothing', () => {
    const access = enroll(mode);
    offer(access, { ...pilotOffer, hireCost: 1e12 });
    const before = soloOperationDesk(access);
    expect(() => hire(access, pilotOffer.id)).toThrow('Insufficient funds');
    expect(() => hire(access, 'somebody-else')).toThrow('Offer not found');
    expect(soloOperationDesk(access)).toEqual(before);
    expect(getPilotRepository().getById('hired-offer-mw')).toBeNull();

    offer(access, pilotOffer);
    expect(() => hire(access, pilotOffer.id, before.head)).toThrow(
      'Campaign changed',
    );
  });

  it('hires staff without a pilot record', () => {
    const access = enroll(mode);
    offer(access, doctorOffer);
    hire(access, doctorOffer.id);
    expect(soloOperationDesk(access).pilots.at(-1)).toMatchObject({
      pilotName: 'Ana Sortek',
      primaryRole: 'Doctor',
    });
    expect(getPilotRepository().getById('hired-offer-doc')).toBeNull();
  });

  it('opens the market of a campaign saved with hiring off, and keeps its offers', () => {
    const access = enroll(mode);
    saveProgress(access, ({ personnelMarket: _market, ...body }) => ({
      ...body,
      options: {
        ...body.options,
        personnelMarketStyle: PersonnelMarketStyle.DISABLED,
      },
    }));
    const { hiring } = soloOperationDesk(access);
    expect(hiring!.length).toBeGreaterThan(0);
    restart();
    expect(soloOperationDesk(access).hiring).toEqual(hiring);
  });

  it('lets a company without a pilot wait until recruits come', () => {
    const access = enroll(mode);
    saveProgress(access, (body) => ({
      ...body,
      rosterProjection: {
        ...body.rosterProjection!,
        pilots: body.rosterProjection!.pilots.map((entry) => ({
          ...entry,
          status: CampaignPilotStatus.KIA,
        })),
      },
    }));
    const desk = soloOperationDesk(access);
    const quote = desk.recovery!.find((q) => q.title === 'Rest for 7 days')!;
    recoverSoloCampaign(access, {
      kind: 'Recover',
      expected: desk.head,
      quoteId: quote.id,
    });
    const later = soloOperationDesk(access);
    const ids = later.hiring!.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(desk.hiring!.length);
    expect(
      later.hiring!.every(
        ({ expirationDate }) =>
          expirationDate >= later.currentDate.slice(0, 10),
      ),
    ).toBe(true);
    expect(
      readSoloSource(soloDatabase(), access).record.body.personnelMarket,
    ).toEqual(later.hiring);
  });
});
