/**
 * What becomes of a captured enemy: seppuku, bondsref, bondsman or prisoner,
 * and how bondsmen leave the guards' books.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisoner } from '@/types/campaign/Prisoner';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

import { capturePrisoners } from '../capture';
import { openPrisonerDecision } from '../decisions';
import { defectionChance } from '../fate';
import { processPrisonerDay } from '../prisonerDay';

const CAPTURES = 1000;
/** No people and no units of our own. */
const NOBODY = { pilots: [], units: [] };

/** A campaign of the given kind fighting `target`; the wizard stores the kind as the faction id. */
function fighting(
  kind: CampaignType,
  target: string,
  year = 3025,
  status = MissionStatus.ACTIVE,
): ICampaign {
  const contract = createContract({
    id: 'contract-1',
    name: 'Raid',
    employerId: 'Davion',
    targetId: target,
    status,
    paymentTerms: createPaymentTerms({
      basePayment: new Money(0),
      successPayment: new Money(0),
      partialPayment: new Money(0),
      failurePayment: new Money(0),
    }),
  });
  return {
    ...createCampaign('Gray Dawn', kind),
    id: 'campaign-1',
    rngSeed: 7,
    currentDate: new Date(`${year}-01-02T00:00:00.000Z`),
    missions: new Map([[contract.id, contract]]),
  };
}

/** A won battle that leaves `CAPTURES` enemy pilots aboard their wrecks. */
function capture(campaign: ICampaign) {
  const outcome = {
    matchId: 'match-1',
    contractId: 'contract-1',
    report: { log: [] },
    unitDeltas: Array.from({ length: CAPTURES }, (_, index) => ({
      unitId: `wreck-${index}`,
      side: GameSide.Opponent,
      destroyed: true,
      finalStatus: UnitFinalStatus.Destroyed,
      pilotState: { killed: false },
    })),
  } as unknown as ICombatOutcome;
  const result = capturePrisoners(campaign, outcome, true);
  return {
    prisoners: result.prisoners ?? [],
    fallen: result.prisonerCustody?.fallen ?? [],
    after: { ...campaign, ...result },
    outcome,
  };
}

const bondsmen = (list: readonly IPrisoner[]) =>
  list.filter((one) => one.bondsmanFrom !== undefined);

it('loses about one Kurita warrior in 36 to seppuku, and nobody else', () => {
  const kurita = capture(fighting(CampaignType.MERCENARY, 'Kurita'));
  expect(kurita.prisoners.length + kurita.fallen.length).toBe(CAPTURES);
  expect(kurita.fallen.length).toBeGreaterThan(10);
  expect(kurita.fallen.length).toBeLessThan(50);
  expect(kurita.fallen.every(({ how }) => how === 'seppuku')).toBe(true);
  const liao = capture(fighting(CampaignType.MERCENARY, 'Liao'));
  expect(liao.fallen).toEqual([]);
  expect(liao.prisoners).toHaveLength(CAPTURES);
});

it('takes the same people, dead or alive, when a match is applied again', () => {
  const first = capture(fighting(CampaignType.MERCENARY, 'Kurita'));
  expect(capturePrisoners(first.after, first.outcome, true)).toEqual({});
});

it('loses one Clan warrior in six to bondsref outside the Clans', () => {
  const taken = capture(fighting(CampaignType.HOUSE_COMMAND, 'Jade Falcon'));
  expect(taken.fallen.length).toBeGreaterThan(130);
  expect(taken.fallen.length).toBeLessThan(200);
  expect(taken.fallen.every(({ how }) => how === 'bondsref')).toBe(true);
  // One who would change sides becomes a bondsman instead of a defector.
  expect(taken.prisoners.some((one) => one.willingToDefect)).toBe(false);
  expect(bondsmen(taken.prisoners).length).toBeGreaterThan(0);
  expect(bondsmen(taken.prisoners).length).toBeLessThan(30);
});

it('makes bondsmen by the honor of the captured Clan and the year', () => {
  const rate = (target: string, year: number) => {
    const { prisoners } = capture(fighting(CampaignType.CLAN, target, year));
    return bondsmen(prisoners).length / prisoners.length;
  };
  // Strict takes everyone, opportunistic a third, liberal nobody.
  expect(rate('Jade Falcon', 3025)).toBe(1);
  expect(rate('Jade Falcon', 3060)).toBeCloseTo(1 / 3, 1);
  expect(rate('Ghost Bear', 3025)).toBe(1);
  expect(rate('Ghost Bear', 3060)).toBe(0);
  expect(rate('Wolf', 3025)).toBeCloseTo(1 / 3, 1);
  expect(rate('Wolf', 3060)).toBe(0);
});

it('makes a bondsman one to six whole weeks after the capture', () => {
  const { prisoners } = capture(fighting(CampaignType.CLAN, 'Jade Falcon'));
  const dates = new Set(prisoners.map((one) => one.bondsmanFrom));
  expect(Array.from(dates).sort()).toEqual([
    '3025-01-09',
    '3025-01-16',
    '3025-01-23',
    '3025-01-30',
    '3025-02-06',
    '3025-02-13',
  ]);
});

it('offers a Clan company no defectors', () => {
  const { prisoners } = capture(fighting(CampaignType.CLAN, 'Davion'));
  expect(prisoners.some((one) => one.willingToDefect)).toBe(false);
});

it('sets the die a prisoner must roll to want to change sides', () => {
  expect(defectionChance('Davion', CampaignType.MERCENARY)).toBe(100);
  expect(defectionChance('Kell Hounds', CampaignType.MERCENARY)).toBe(80);
  expect(defectionChance('Wolf', CampaignType.HOUSE_COMMAND)).toBe(100);
  expect(defectionChance('Wolf', CampaignType.MERCENARY)).toBe(500);
  expect(defectionChance('Wolf', CampaignType.PIRATE)).toBe(500);
});

const captive = (index: number, over: Partial<IPrisoner> = {}): IPrisoner => ({
  id: `p${index}`,
  name: `Captive ${index}`,
  faction: 'Davion',
  capturedOn: '3025-01-02',
  matchId: 'match-old',
  contractId: 'contract-1',
  willingToDefect: false,
  ...over,
});

it('counts no bondsman against the guards or in a ransom', () => {
  const ended = fighting(
    CampaignType.CLAN,
    'Davion',
    3025,
    MissionStatus.SUCCESS,
  );
  const crowded: ICampaign = {
    ...ended,
    prisoners: Array.from({ length: 120 }, (_, index) =>
      captive(index, { bondsmanFrom: '3025-01-09' }),
    ).concat(captive(200)),
    prisonerCustody: {
      decision: {
        kind: 'overflow',
        openedOn: '3025-01-01',
        freeIds: ['p200'],
        executeIds: ['p200'],
      },
    },
  };
  expect(openPrisonerDecision(crowded, NOBODY)).toBeUndefined();
  let next = crowded;
  for (let day = 2; day < 6; day += 1)
    next = processPrisonerDay(
      next,
      new Date(`3025-01-0${day}T00:00:00.000Z`),
      NOBODY,
    ).campaign;
  expect(next.prisonerRansomOffer?.prisonerIds ?? ['p200']).toEqual(['p200']);
  expect(bondsmen(next.prisoners!).some((one) => one.contractEnded)).toBe(
    false,
  );
});

it('reports the dead once and each bondsman on their day', () => {
  const campaign: ICampaign = {
    ...fighting(CampaignType.CLAN, 'Davion'),
    prisoners: [captive(0, { bondsmanFrom: '3025-01-09' })],
    prisonerCustody: {
      fallen: [{ id: 'x', name: 'Kai', faction: 'Kurita', how: 'seppuku' }],
    },
  };
  const on = (next: ICampaign, day: string) =>
    processPrisonerDay(next, new Date(`${day}T00:00:00.000Z`), NOBODY);
  const first = on(campaign, '3025-01-02');
  expect(first.events.map(({ title }) => title)).toEqual(['Seppuku']);
  expect(first.campaign.prisonerCustody?.fallen).toBeUndefined();
  expect(on(first.campaign, '3025-01-03').events).toEqual([]);
  expect(
    on(first.campaign, '3025-01-09').events.map(({ title }) => title),
  ).toContain('New Bondsman');
});
