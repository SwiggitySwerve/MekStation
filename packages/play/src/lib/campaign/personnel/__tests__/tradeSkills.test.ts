import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import { withSeatTrades } from '../crewTrade';
import {
  keptSkills,
  laterTrades,
  learnedSkills,
  recordTrade,
  skillsInTrade,
  tradeSkillStep,
} from '../tradeSkills';
import { tradeCost } from '../tradeTraining';

const on = { useTradeSkills: true };
const record = { gunnery: 3, piloting: 4 };
const mekPilot = { primaryRole: Role.PILOT };
const driver = {
  ...mekPilot,
  secondaryRole: Role.VEHICLE_DRIVER,
  trades: [Role.VEHICLE_DRIVER],
};
const own = { 'Gunnery/Vehicle': 6, 'Piloting/Ground': 7 };

it('has the record’s skills in every trade until a trade has its own', () => {
  expect(skillsInTrade(driver, Role.VEHICLE_DRIVER, record, on)).toEqual(
    record,
  );
  const trained = { ...driver, tradeSkills: own };
  expect(skillsInTrade(trained, Role.VEHICLE_DRIVER, record, on)).toEqual({
    gunnery: 6,
    piloting: 7,
  });
  expect(skillsInTrade(trained, Role.PILOT, record, on)).toEqual(record);
  // The three vehicle trades share their gunnery, as in MekHQ.
  expect(skillsInTrade(trained, Role.VEHICLE_CREW_VTOL, record, on)).toEqual({
    gunnery: 6,
    piloting: 4,
  });
  expect(
    skillsInTrade(
      trained,
      [Role.VESSEL_PILOT, Role.VEHICLE_DRIVER],
      record,
      on,
    ),
  ).toEqual({ gunnery: 6, piloting: 7 });
});

it('leaves the stored values unused while the option is off', () => {
  const trained = { ...driver, tradeSkills: own };
  expect(skillsInTrade(trained, Role.VEHICLE_DRIVER, record, {})).toBe(record);
  expect(keptSkills(trained, 'gunnery', record, {})).toEqual({});
  expect(learnedSkills(mekPilot, Role.VEHICLE_DRIVER, {})).toEqual({});
  expect(laterTrades(trained, record, {})).toEqual([]);
});

it('learns a trade at level 0, for the price of that level', () => {
  expect(learnedSkills(mekPilot, Role.VEHICLE_DRIVER, on)).toEqual({
    tradeSkills: { 'Gunnery/Vehicle': 8, 'Piloting/Ground': 8 },
  });
  expect(learnedSkills(mekPilot, Role.PROTOMEK_PILOT, on)).toEqual({
    tradeSkills: { 'Gunnery/Proto': 8, 'Piloting/Proto': 7 },
  });
  expect(tradeCost(mekPilot, Role.VEHICLE_DRIVER, record, on)).toBe(40);
  // Gunnery/Vehicle is there already.
  expect(
    learnedSkills({ ...driver, tradeSkills: own }, Role.VEHICLE_CREW_VTOL, on),
  ).toEqual({ tradeSkills: { ...own, 'Piloting/VTOL': 8 } });
});

it('writes down the later trades before the record is trained, and only once', () => {
  expect(keptSkills(driver, 'gunnery', record, on)).toEqual({
    tradeSkills: { 'Gunnery/Vehicle': 3 },
  });
  expect(
    keptSkills({ ...driver, tradeSkills: own }, 'gunnery', record, on),
  ).toEqual({});
  expect(keptSkills(mekPilot, 'gunnery', record, on)).toEqual({});
  // A naval crewman and a driver share the gunnery: nothing to keep apart.
  expect(
    keptSkills(
      { primaryRole: Role.VEHICLE_DRIVER, trades: [Role.VEHICLE_CREW_NAVAL] },
      'gunnery',
      record,
      on,
    ),
  ).toEqual({});
});

it('prices each step of a later trade by the level it reaches', () => {
  const at = (value: number) =>
    tradeSkillStep(
      { ...driver, tradeSkills: { ...own, 'Gunnery/Vehicle': value } },
      'Gunnery/Vehicle',
      record,
      on,
    )?.cost;
  expect([8, 7, 6, 5, 0].map(at)).toEqual([10, 20, 30, 40, undefined]);
  expect(tradeSkillStep(driver, 'Gunnery/Vehicle', record, on)).toMatchObject({
    value: 3,
    cost: 60,
  });
  // The first trade is trained on the record.
  expect(tradeSkillStep(driver, 'Gunnery/Mek', record, on)).toBeUndefined();
});

it.each([
  ['a ’Mech Pilot', Role.PILOT, []],
  ['a Vehicle Driver', Role.VEHICLE_DRIVER, ['Gunnery/Mek', 'Piloting/Mek']],
])(
  'trains %s who learns LAM only in skills a LAM fights with',
  (_, primaryRole, names) => {
    const person = { primaryRole, secondaryRole: Role.LAM_PILOT };
    const tradeSkills = learnedSkills({ primaryRole }, Role.LAM_PILOT, on);
    const [lam] = laterTrades({ ...person, ...tradeSkills }, record, on);
    expect(lam).toMatchObject({ trade: Role.LAM_PILOT });
    expect(lam!.steps.map(({ name }) => name)).toEqual(names);
    // An aerospace pilot does fight with the others.
    const [, aero] = laterTrades(
      { ...person, ...tradeSkills, trades: [Role.AEROSPACE_PILOT] },
      record,
      on,
    );
    expect(aero!.steps.map(({ name }) => name)).toEqual([
      'Gunnery/Aero',
      'Piloting/Aero',
    ]);
  },
);

it('loses no value when the main job changes', () => {
  const person = { ...mekPilot, pilotId: 'a', tradeSkills: own };
  const [changed] = withSeatTrades(
    [{ unitId: 'tank', pilotId: 'a' }],
    [person],
    () => Role.VEHICLE_DRIVER,
  );
  expect(changed!.primaryRole).toBe(Role.VEHICLE_DRIVER);
  expect(skillsInTrade(changed!, Role.VEHICLE_DRIVER, record, on)).toEqual({
    gunnery: 6,
    piloting: 7,
  });
  expect(skillsInTrade(changed!, Role.PILOT, record, on)).toEqual(record);
  // The record stays a 'Mech pilot's; the new main job is trained by itself.
  expect(recordTrade(changed!)).toBe(Role.PILOT);
  expect(tradeSkillStep(changed!, 'Gunnery/Vehicle', record, on)?.value).toBe(
    6,
  );
});

it('trains the second trade in one campaign and not in another with the same pilot', () => {
  const here = { ...driver, tradeSkills: { ...own, 'Gunnery/Vehicle': 2 } };
  const there = driver;
  expect(skillsInTrade(here, Role.VEHICLE_DRIVER, record, on).gunnery).toBe(2);
  expect(skillsInTrade(there, Role.VEHICLE_DRIVER, record, on)).toEqual(record);
});
