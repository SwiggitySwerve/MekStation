/**
 * Solo pilot orders and passive recovery. Prices are provisional Solo prices,
 * not upstream parity values. Skill costs come from the campaign skill owner.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IInjury } from '@/types/campaign/Person';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import {
  SOLO_PILOT_DAY_PRICE,
  recoverPilotOverTime,
  restDaysNeeded,
  restPilot,
  soloPilotOrders as soloPilotOrdersOn,
} from '../soloPilotRecovery';

const entry: SerializedCampaignRosterEntry = {
  pilotId: 'p1',
  pilotName: 'Mara Voss',
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 30,
  campaignXpEarned: 10,
  campaignKills: 0,
  campaignMissions: 1,
  hireDate: '3025-01-01T00:00:00.000Z',
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  assignedUnitId: 'alpha',
};

const pilot: IPilot = {
  id: 'p1',
  name: 'Mara Voss',
  type: PilotType.Persistent,
  status: PilotStatus.Active,
  skills: { gunnery: 4, piloting: 5 },
  wounds: 0,
  abilities: [],
  createdAt: '3025-01-01T00:00:00.000Z',
  updatedAt: '3025-01-01T00:00:00.000Z',
};

const options: ICampaignOptions = {
  ...createDefaultCampaignOptions(),
  vocationalXP: 2,
  xpCostMultiplier: 1,
};

const injury: IInjury = {
  id: 'burn',
  type: 'Burn',
  location: 'Left Arm',
  severity: 1,
  daysToHeal: 3,
  permanent: false,
  acquired: new Date('3025-06-01T00:00:00Z'),
};

function wounded(
  patch: Partial<SerializedCampaignRosterEntry> = {},
): SerializedCampaignRosterEntry {
  return {
    ...entry,
    status: CampaignPilotStatus.Wounded,
    wounds: 2,
    recoveryTime: 14,
    ...patch,
  };
}

const today = new Date('3025-06-01T00:00:00.000Z');
const soloPilotOrders = (
  person: SerializedCampaignRosterEntry,
  record: IPilot,
  rules: ICampaignOptions,
) => soloPilotOrdersOn(person, record, { options: rules, currentDate: today });

const order = (
  orders: ReturnType<typeof soloPilotOrders>,
  kind: string,
  skill?: string,
) =>
  orders.find(
    (o) =>
      o.kind === kind &&
      (skill === undefined || o.title.toLowerCase().includes(skill)),
  );

describe('recoverPilotOverTime', () => {
  it('lowers the recovery counter by the elapsed days and keeps the wounds', () => {
    const out = recoverPilotOverTime(wounded(), 5);
    expect(out).toEqual(wounded({ recoveryTime: 9 }));
  });

  it('clears wounds and restores Active once the counter reaches 0', () => {
    expect(recoverPilotOverTime(wounded(), 14)).toEqual({
      ...wounded(),
      wounds: 0,
      recoveryTime: 0,
      status: CampaignPilotStatus.Active,
    });
    expect(recoverPilotOverTime(wounded(), 40).recoveryTime).toBe(0);
  });

  it('heals Critical pilots the same way', () => {
    const critical = wounded({
      status: CampaignPilotStatus.Critical,
      wounds: 5,
      recoveryTime: 35,
    });
    expect(recoverPilotOverTime(critical, 34)).toEqual({
      ...critical,
      recoveryTime: 1,
    });
    expect(recoverPilotOverTime(critical, 35)).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
    });
  });

  it('heals injuries with rest, one after another, and with clinic care', () => {
    const lasting = { ...injury, id: 'old', permanent: true };
    const patient = wounded({
      recoveryTime: 6,
      injuries: [lasting, injury, { ...injury, id: 'arm' }],
    });
    expect(recoverPilotOverTime(patient, 4)).toMatchObject({
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 2,
      injuries: [lasting, { id: 'arm', daysToHeal: 2 }],
    });
    const back = { status: CampaignPilotStatus.Active, wounds: 0 };
    const rested = recoverPilotOverTime(patient, 6);
    expect(rested).toMatchObject(back);
    expect(rested.injuries).toEqual([lasting]);
    const [care] = soloPilotOrders(patient, pilot, options);
    expect(care.blocked).toBeUndefined();
    expect(care.pilot).toMatchObject(back);
    expect(care.pilot?.injuries).toEqual([lasting]);
  });

  it('clears residual wounds after a completed recovery clock, preserving permanent injuries', () => {
    const prior = {
      ...entry,
      wounds: 1,
      injuries: [{ ...injury, permanent: true }],
    };
    const out = recoverPilotOverTime(prior, 1);
    expect(out).toEqual({ ...prior, wounds: 0 });
    expect(soloPilotOrders(out, pilot, options)[0].kind).toBe('practice');
  });

  it.each([
    CampaignPilotStatus.KIA,
    CampaignPilotStatus.MIA,
    CampaignPilotStatus.Retired,
    CampaignPilotStatus.Deserted,
    CampaignPilotStatus.Active,
  ])('never changes a %s pilot', (status) => {
    const pilotEntry = wounded({ status });
    expect(recoverPilotOverTime(pilotEntry, 30)).toBe(pilotEntry);
  });

  it('never resurrects a wounded pilot whose departure is recorded', () => {
    const gone = wounded({ departureReason: 'retired' });
    expect(recoverPilotOverTime(gone, 30)).toBe(gone);
  });

  it('changes nothing when no day passed', () => {
    const pilotEntry = wounded({ recoveryTime: 0 });
    expect(recoverPilotOverTime(pilotEntry, 0)).toBe(pilotEntry);
  });

  it('never grants clearance from missing or invalid recovery data', () => {
    for (const recoveryTime of [Number.NaN, -3, undefined, 1.5]) {
      const legacy = wounded({ recoveryTime: recoveryTime as number });
      expect(recoverPilotOverTime(legacy, 1)).toBe(legacy);
      expect(soloPilotOrders(legacy, pilot, options)[0].blocked).toMatch(
        /record/i,
      );
    }
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects %p elapsed days',
    (days) => {
      expect(() => recoverPilotOverTime(wounded(), days)).toThrow(RangeError);
    },
  );
});

it('heals nothing and sells no clinic care under Alternate Medical', () => {
  const patient = wounded({ injuries: [injury] });
  expect(recoverPilotOverTime(patient, 30, MedicalSystem.ALTERNATE)).toBe(
    patient,
  );
  const [care] = soloPilotOrders(patient, pilot, {
    ...options,
    medicalSystem: MedicalSystem.ALTERNATE,
  });
  expect(care?.pilot).toBeUndefined();
  expect(care?.blocked).toContain('Alternate Medical');
});

describe('resting under Advanced Medical', () => {
  const patient = wounded({
    recoveryTime: 30,
    injuries: [
      { ...injury, id: 'short', daysToHeal: 10 },
      { ...injury, id: 'long', daysToHeal: 30 },
    ],
  });

  it('heals every injury at once and leaves the longest one to wait for', () => {
    expect(
      recoverPilotOverTime(patient, 4, MedicalSystem.ADVANCED),
    ).toMatchObject({
      wounds: 2,
      recoveryTime: 26,
      injuries: [{ daysToHeal: 6 }, { daysToHeal: 26 }],
    });
    expect(
      recoverPilotOverTime(patient, 10, MedicalSystem.ADVANCED),
    ).toMatchObject({
      wounds: 1,
      recoveryTime: 20,
      injuries: [{ id: 'long' }],
    });
    expect(
      recoverPilotOverTime(patient, 30, MedicalSystem.ADVANCED),
    ).toMatchObject({ status: CampaignPilotStatus.Active, injuries: [] });
  });

  it('quotes clinic care only while it beats the longest injury', () => {
    const rules = { ...options, medicalSystem: MedicalSystem.ADVANCED };
    const [care] = soloPilotOrders(patient, pilot, rules);
    expect(care).toMatchObject({ days: 2, cost: 2 * SOLO_PILOT_DAY_PRICE });
    expect(care.details).toContain('2 wounds, 30 days of rest left');
    expect(care.pilot).toMatchObject({ wounds: 0, injuries: [] });
    const [late] = soloPilotOrders(
      recoverPilotOverTime(patient, 28, MedicalSystem.ADVANCED),
      pilot,
      rules,
    );
    expect(late.blocked).toBeUndefined();
    expect(late.days).toBe(1);
  });
});

describe('soloPilotOrders: care', () => {
  it('offers paid clinic care at one day per wound that returns the pilot to duty', () => {
    const patient = wounded({ injuries: [{ ...injury, permanent: true }] });
    const orders = soloPilotOrders(patient, pilot, options);
    expect(orders.map((o) => o.kind)).toEqual(['care']);
    const care = orders[0];
    expect(care).toMatchObject({
      kind: 'care',
      pilotId: 'p1',
      days: 2,
      cost: 2 * SOLO_PILOT_DAY_PRICE,
      stock: [],
    });
    expect(care.blocked).toBeUndefined();
    expect(care.skills).toBeUndefined();
    expect(care.title).toContain('Mara Voss');
    expect(care.details.join('\n')).toMatch(/1,000 C-bills/);
    expect(care.details).toContain('Tracked injury unchanged (1)');
    expect(care.pilot).toEqual({
      ...patient,
      wounds: 0,
      recoveryTime: 0,
      status: CampaignPilotStatus.Active,
    });
  });

  it('charges at least one day for a wounded pilot without wounds', () => {
    const care = soloPilotOrders(wounded({ wounds: 0 }), pilot, options)[0];
    expect(care).toMatchObject({ days: 1, cost: SOLO_PILOT_DAY_PRICE });
  });

  it('treats a Critical pilot', () => {
    const critical = wounded({
      status: CampaignPilotStatus.Critical,
      wounds: 5,
      recoveryTime: 35,
    });
    const care = soloPilotOrders(critical, pilot, options)[0];
    expect(care).toMatchObject({ kind: 'care', days: 5, cost: 5000 });
    expect(care.pilot?.status).toBe(CampaignPilotStatus.Active);
  });

  it('blocks care that would not be faster than rest', () => {
    const care = soloPilotOrders(
      wounded({ recoveryTime: 2 }),
      pilot,
      options,
    )[0];
    expect(care.blocked).toMatch(/2 days/);
    expect(care.pilot).toBeUndefined();
  });
});

describe('soloPilotOrders: who gets orders', () => {
  it.each([
    CampaignPilotStatus.KIA,
    CampaignPilotStatus.MIA,
    CampaignPilotStatus.Retired,
    CampaignPilotStatus.Deserted,
  ])('offers nothing to a %s pilot', (status) => {
    expect(soloPilotOrders({ ...entry, status }, pilot, options)).toEqual([]);
  });

  it('offers nothing to a departed pilot whose status stayed Active', () => {
    expect(
      soloPilotOrders(
        { ...entry, departureReason: 'deserted' },
        pilot,
        options,
      ),
    ).toEqual([]);
  });

  it('offers nothing when the vault pilot is a different person', () => {
    expect(soloPilotOrders(entry, { ...pilot, id: 'p2' }, options)).toEqual([]);
  });

  it('offers nothing to an Active pilot who still carries wounds', () => {
    expect(soloPilotOrders({ ...entry, wounds: 1 }, pilot, options)).toEqual(
      [],
    );
  });

  it('does not train an active pilot with an unresolved recovery clock or injury', () => {
    for (const patch of [{ recoveryTime: 1 }, { injuries: [injury] }]) {
      expect(soloPilotOrders({ ...entry, ...patch }, pilot, options)).toEqual(
        [],
      );
    }
  });

  it('lists an uninjured pilot practice, then gunnery, then piloting', () => {
    const orders = soloPilotOrders(entry, pilot, options);
    expect(orders.map((o) => o.kind)).toEqual(['practice', 'train', 'train']);
    expect(orders[1].title).toMatch(/gunnery/i);
    expect(orders[2].title).toMatch(/piloting/i);
  });

  it('does not change its inputs', () => {
    const before = JSON.stringify([entry, pilot]);
    soloPilotOrders(entry, pilot, options);
    soloPilotOrders(wounded(), pilot, options);
    expect(JSON.stringify([entry, pilot])).toBe(before);
  });
});

describe('soloPilotOrders: paid training', () => {
  const train = (rules: ICampaignOptions) =>
    soloPilotOrders(entry, pilot, rules).find((o) => o.kind === 'train');

  it('adds the C-bill price of a new level to the order', () => {
    const free = train({ ...options, trainingCostsMoney: false });
    const paid = train({ ...options, trainingCostsMoney: true });
    expect(free?.cost).toBe(SOLO_PILOT_DAY_PRICE);
    // The pilot's gunnery 4 to 3 reaches Veteran: 200 support points.
    expect(paid?.cost).toBe(SOLO_PILOT_DAY_PRICE + 2_000_000);
    expect(paid?.details.join(' ')).toContain('Training costs');
  });
});

describe('soloPilotOrders: practice', () => {
  it('does not charge for an award that cannot be recorded exactly', () => {
    for (const patch of [
      { xp: Number.MAX_SAFE_INTEGER },
      { campaignXpEarned: Number.MAX_SAFE_INTEGER },
    ]) {
      const practice = soloPilotOrders(
        { ...entry, ...patch },
        pilot,
        options,
      )[0];
      expect(practice.blocked).toMatch(/XP/);
      expect(practice.pilot).toBeUndefined();
    }
  });

  it('offers the fewest whole practice days to reach the next skill, with a separate training decision', () => {
    const novice = { ...entry, xp: 1, campaignXpEarned: 1 };
    const courses = soloPilotOrders(novice, pilot, options).filter(
      (row) => row.kind === 'practice',
    );
    expect(courses.map((row) => row.days)).toEqual([1, 6]);
    const course = courses[1];
    expect(course.cost).toBe(6 * SOLO_PILOT_DAY_PRICE);
    expect(course.pilot).toMatchObject({ xp: 13, campaignXpEarned: 13 });
    expect(course.skills).toBeUndefined();
    expect(course.details.join(' ')).toContain('Piloting');
    const ready = soloPilotOrders(course.pilot!, pilot, options);
    expect(order(ready, 'train', 'piloting')?.pilot?.xp).toBe(1);
    expect(order(ready, 'train', 'gunnery')?.blocked).toBeTruthy();
  });

  it('does not duplicate a one-day practice order or bypass disabled simulator XP', () => {
    const novice = { ...entry, xp: 10 };
    for (const vocationalXP of [2, 0]) {
      const choices = soloPilotOrders(novice, pilot, {
        ...options,
        vocationalXP,
      });
      expect(
        choices.filter((row) => row.kind === 'practice').map((row) => row.days),
      ).toEqual([1]);
    }
  });

  it('credits campaign XP from the vocational owner for one paid day', () => {
    const practice = order(soloPilotOrders(entry, pilot, options), 'practice')!;
    expect(practice).toMatchObject({
      pilotId: 'p1',
      days: 1,
      cost: SOLO_PILOT_DAY_PRICE,
      stock: [],
    });
    expect(practice.blocked).toBeUndefined();
    expect(practice.skills).toBeUndefined();
    expect(practice.pilot).toEqual({
      ...entry,
      xp: 32,
      campaignXpEarned: 12,
    });
    expect(practice.title).toContain('Mara Voss');
    expect(practice.details.join('\n')).toMatch(/30 → 32/);
  });

  it('uses the vocational default when the option is unset', () => {
    const { vocationalXP: _unset, ...rest } = options;
    const practice = order(soloPilotOrders(entry, pilot, rest), 'practice')!;
    expect(practice.pilot).toMatchObject({ xp: 31, campaignXpEarned: 11 });
  });

  it('is blocked when simulator XP is off', () => {
    const practice = order(
      soloPilotOrders(entry, pilot, { ...options, vocationalXP: 0 }),
      'practice',
    )!;
    expect(practice.blocked).toMatch(/off/i);
    expect(practice.pilot).toBeUndefined();
  });

  it('is blocked when the XP record is missing', () => {
    const practice = order(
      soloPilotOrders({ ...entry, xp: Number.NaN }, pilot, options),
      'practice',
    )!;
    expect(practice.blocked).toMatch(/XP record/);
    expect(practice.pilot).toBeUndefined();
  });
});

describe('soloPilotOrders: train', () => {
  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_VALUE])(
    'disables training when the XP multiplier cannot produce a safe price (%s)',
    (xpCostMultiplier) => {
      const orders = soloPilotOrders(entry, pilot, {
        ...options,
        xpCostMultiplier,
      });
      const skill = order(orders, 'train', 'gunnery')!;
      expect(skill.blocked).toMatch(/cost/i);
      expect(skill.training).toBeUndefined();
      expect(skill.skills).toBeUndefined();
    },
  );

  it('spends roster XP from the campaign skill table and lowers the vault TN', () => {
    const orders = soloPilotOrders(entry, pilot, options);
    // Campaign level = catalog TN 7 - vault TN. Gunnery 4 is level 3,
    // so reaching 4 costs 16; piloting 5 is level 2, so reaching 3 costs 12.
    const gunnery = order(orders, 'train', 'gunnery')!;
    expect(gunnery).toMatchObject({
      kind: 'train',
      pilotId: 'p1',
      days: 1,
      cost: SOLO_PILOT_DAY_PRICE,
      stock: [],
      pilot: { ...entry, xp: 14 },
      skills: { gunnery: 3, piloting: 5 },
    });
    expect(gunnery.blocked).toBeUndefined();
    expect(gunnery.title).toContain('Mara Voss');
    expect(gunnery.title).toContain('4 → 3');
    expect(gunnery.details.join('\n')).toMatch(/30 → 14/);
    expect(gunnery.details.join('\n')).toMatch(/lower is better/i);

    const piloting = order(orders, 'train', 'piloting')!;
    expect(piloting.pilot).toEqual({ ...entry, xp: 18 });
    expect(piloting.skills).toEqual({ gunnery: 4, piloting: 4 });
  });

  it('applies trait modifiers through the skill owner', () => {
    const slow = { ...entry, traits: { slowLearner: true } };
    const gunnery = order(
      soloPilotOrders(slow, pilot, options),
      'train',
      'gunnery',
    )!;
    // round(16 × 1.2) = 19
    expect(gunnery.pilot?.xp).toBe(11);
  });

  it('applies the campaign XP cost multiplier', () => {
    const gunnery = order(
      soloPilotOrders(entry, pilot, { ...options, xpCostMultiplier: 1.5 }),
      'train',
      'gunnery',
    )!;
    // 16 × 1.5 = 24
    expect(gunnery.pilot?.xp).toBe(6);
  });

  it('never makes training free under a zero multiplier', () => {
    const gunnery = order(
      soloPilotOrders(entry, pilot, { ...options, xpCostMultiplier: 0 }),
      'train',
      'gunnery',
    )!;
    expect(gunnery.pilot?.xp).toBe(29);
  });

  it('is blocked when XP is too low and shows what is needed', () => {
    const poor = { ...entry, xp: 15 };
    const gunnery = order(
      soloPilotOrders(poor, pilot, options),
      'train',
      'gunnery',
    )!;
    expect(gunnery.blocked).toMatch(/16 XP/);
    expect(gunnery.blocked).toMatch(/15/);
    expect(gunnery.details.join(' ')).not.toContain('→ -1');
    expect(gunnery.pilot).toBeUndefined();
    expect(gunnery.skills).toBeUndefined();
    // Exactly enough XP is enough.
    const exact = order(
      soloPilotOrders({ ...entry, xp: 16 }, pilot, options),
      'train',
      'gunnery',
    )!;
    expect(exact.blocked).toBeUndefined();
    expect(exact.pilot?.xp).toBe(0);
  });

  it('is blocked at the best rating', () => {
    const ace = { ...pilot, skills: { gunnery: 1, piloting: 2 } };
    const orders = soloPilotOrders({ ...entry, xp: 500 }, ace, options);
    const gunnery = order(orders, 'train', 'gunnery')!;
    expect(gunnery.blocked).toMatch(/best/i);
    expect(gunnery.skills).toBeUndefined();
    // Piloting 2 is campaign level 5, so reaching 6 costs 32.
    const piloting = order(orders, 'train', 'piloting')!;
    expect(piloting.skills).toEqual({ gunnery: 1, piloting: 1 });
    expect(piloting.pilot?.xp).toBe(468);
  });

  it('is blocked for a rating outside the campaign skill table', () => {
    const green = { ...pilot, skills: { gunnery: 8, piloting: 7 } };
    const orders = soloPilotOrders({ ...entry, xp: 500 }, green, options);
    expect(order(orders, 'train', 'gunnery')?.blocked).toMatch(/table/i);
    // Piloting 7 is campaign level 0, so reaching 1 costs 8.
    expect(order(orders, 'train', 'piloting')?.pilot?.xp).toBe(492);
  });

  it('is blocked when the vault skill is missing or invalid', () => {
    const broken = {
      ...pilot,
      skills: { gunnery: Number.NaN, piloting: 4.5 },
    } as IPilot;
    const orders = soloPilotOrders({ ...entry, xp: 500 }, broken, options);
    expect(order(orders, 'train', 'gunnery')?.blocked).toMatch(/record/i);
    expect(order(orders, 'train', 'piloting')?.blocked).toMatch(/record/i);
  });
});

describe('resting at the campaign healing speed', () => {
  const at = (healingRateMultiplier: number) => ({
    options: { ...options, healingRateMultiplier },
    currentDate: today,
  });

  it('changes nothing at speed 1', () => {
    expect(restPilot(wounded(), at(1), 5)).toEqual(
      recoverPilotOverTime(wounded(), 5),
    );
    expect(restDaysNeeded(wounded(), at(1))).toBe(14);
  });

  it('makes up two days a day at speed 2 and every other day at 0.5', () => {
    expect(restPilot(wounded(), at(2), 5).recoveryTime).toBe(4);
    expect(restDaysNeeded(wounded(), at(2))).toBe(7);
    expect(restPilot(wounded(), at(0.5), 4).recoveryTime).toBe(12);
    expect(restDaysNeeded(wounded(), at(0.5))).toBe(28);
    expect(restPilot(wounded(), at(2), 7).status).toBe(
      CampaignPilotStatus.Active,
    );
  });

  it('compares clinic care with the calendar days of rest', () => {
    const [fast] = soloPilotOrders(
      wounded({ recoveryTime: 4 }),
      pilot,
      at(2).options,
    );
    expect(fast.blocked).toBe('Rest alone returns Mara Voss to duty in 2 days');
    const [slow] = soloPilotOrders(wounded(), pilot, at(0.5).options);
    expect(slow.details).toContain('2 wounds, 28 days of rest left');
    expect(slow.blocked).toBeUndefined();
  });

  it('counts injuries still open after a switch of medical system', () => {
    // Advanced Medical left the longest injury's days on the clock.
    const switched = wounded({
      recoveryTime: 7,
      injuries: [
        { ...injury, id: 'a', daysToHeal: 7 },
        { ...injury, id: 'b', daysToHeal: 7 },
      ],
    });
    expect(restDaysNeeded(switched, at(1))).toBe(14);
    const advanced = {
      ...at(1),
      options: { ...options, medicalSystem: MedicalSystem.ADVANCED },
    };
    expect(restDaysNeeded({ ...switched, recoveryTime: 14 }, advanced)).toBe(7);
  });
});

it('heals somebody on leave and leaves them on leave', () => {
  const hurt = wounded({ status: CampaignPilotStatus.OnLeave });
  expect(recoverPilotOverTime(hurt, 13)).toMatchObject({
    status: CampaignPilotStatus.OnLeave,
    recoveryTime: 1,
  });
  expect(recoverPilotOverTime(hurt, 14)).toMatchObject({
    status: CampaignPilotStatus.OnLeave,
    wounds: 0,
    recoveryTime: 0,
  });
  expect(
    restDaysNeeded(hurt, { options, currentDate: new Date('3025-06-01') }),
  ).toBe(14);
  // Nothing to heal, nothing to do.
  const fit = { ...entry, status: CampaignPilotStatus.OnLeave };
  expect(recoverPilotOverTime(fit, 5)).toBe(fit);
});

describe('soloPilotOrders: later trades', () => {
  const driver = {
    ...entry,
    xp: 500,
    secondaryRole: CampaignPersonnelRole.VEHICLE_DRIVER,
    trades: [CampaignPersonnelRole.VEHICLE_DRIVER],
  };

  it('trains a later trade on the roster and leaves the pilot record alone', () => {
    const work = order(
      soloPilotOrders(driver, pilot, options),
      'train',
      'vehicle driver gunnery',
    );
    expect(work).toMatchObject({
      title: 'Train Mara Voss in Vehicle Driver Gunnery 4 → 3',
      pilot: { xp: 450, tradeSkills: { 'Gunnery/Vehicle': 3 } },
    });
    expect(work).not.toHaveProperty('skills');
  });

  it('keeps the later trade where it was when the record is trained', () => {
    expect(
      order(soloPilotOrders(driver, pilot, options), 'train', 'in gunnery'),
    ).toMatchObject({
      pilot: { tradeSkills: { 'Gunnery/Vehicle': 4 } },
      skills: { gunnery: 3, piloting: 5 },
    });
  });

  it('offers only the record’s skills while the option is off', () => {
    const orders = soloPilotOrders(driver, pilot, {
      ...options,
      useTradeSkills: false,
    });
    expect(orders.filter(({ kind }) => kind === 'train')).toHaveLength(2);
    expect(order(orders, 'train', 'in gunnery')?.pilot).not.toHaveProperty(
      'tradeSkills',
    );
  });
});
