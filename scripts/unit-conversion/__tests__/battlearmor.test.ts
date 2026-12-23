/**
 * Battle armor source facts, from the pinned files. Port of
 * test_blk_battlearmor_fidelity.py and of the battle armor cases of
 * test_blk_mixed_chassis.py and test_weapon_quirk_conversion.py.
 */
import { createHash } from 'node:crypto';

import fixtureFile from '../../__tests__/fixtures/blk_battlearmor_fidelity.json';
import {
  armManipulators,
  battlearmor,
  parseMounts,
} from '../families/battlearmor';
import { Float } from '../json';
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { blkFile, setBlock } from './helpers';

const { fixtures } = fixtureFile;
const [first] = fixtures;
if (!first) throw new Error('No battle armor fixture');
const BODY = first.blk;

function block(body: string, name: string): string | undefined {
  return new RegExp(`<${name}>\\s*(.*?)\\s*</${name}>`, 'si').exec(body)?.[1];
}

function without(body: string, name: string): string {
  return body.replace(new RegExp(`<${name}>.*?</${name}>`, 'gsi'), '');
}

/** Replaces a block, whatever the case of its name. */
function replaced(body: string, name: string, value: string): string {
  return setBlock(without(body, name), name, value);
}

function convert(body: string) {
  const unit = battlearmor.convert(blkFile(body));
  if (!unit) throw new Error('The converter gave no unit');
  return unit;
}

type Item = {
  name: string;
  location: string;
  unitLocation: string;
  [field: string]: unknown;
};

function equipmentOf(body: string): readonly Item[] {
  return convert(body).equipment as unknown as Item[];
}

function expectRejected(body: string): void {
  expect(() => convert(body)).toThrow(SourceError);
}

const WEIGHTS = ['PAL', 'LIGHT', 'MEDIUM', 'HEAVY', 'ASSAULT'];
const ARMOR: Readonly<Record<string, string>> = {
  28: 'STANDARD',
  30: 'BA_STANDARD_ADVANCED',
  31: 'BA_STEALTH_BASIC',
  32: 'STEALTH',
  33: 'STEALTH_IMPROVED',
  34: 'STEALTH_PROTOTYPE',
  35: 'FIRE_RESISTANT',
  36: 'MIMETIC',
  37: 'REFLECTIVE',
  38: 'REACTIVE',
};

describe('battle armor conversion', () => {
  it.each(fixtures)('keeps the facts of $path', ({ blk, sha256 }) => {
    expect(createHash('sha256').update(blk).digest('hex')).toBe(sha256);
    const unit = convert(blk);
    const squadSize = Number(block(blk, 'Trooper Count'));
    const motion = block(blk, 'motion_type');
    const jump = Number(block(blk, 'jumpingMP') ?? 0);
    const movement = unit.movement as Record<string, number>;
    expect(unit).toMatchObject({
      weightClass: WEIGHTS[Number(block(blk, 'weightclass'))],
      squadSize,
      tonnage: squadSize,
      armor: {
        type: ARMOR[block(blk, 'armor_type') ?? ''],
        perTrooper: Number(block(blk, 'armor')),
      },
    });
    expect(movement.groundMP).toBe(Number(block(blk, 'cruiseMP')));
    const field =
      motion === 'UMU' ? 'umuMP' : motion === 'VTOL' ? 'vtolMP' : 'jumpMP';
    expect(movement[field]).toBe(jump);

    const group = block(blk, 'type')?.split(')')[0]?.includes('Clan')
      ? 'Point'
      : 'Squad';
    const lines = (block(blk, `${group} Equipment`) ?? '')
      .split('\n')
      .filter((line) => line.trim());
    expect(
      equipmentOf(blk)
        .filter((item) => item.unitLocation === group)
        .map((item) => item.name),
    ).toStrictEqual(
      lines.map(
        (line) =>
          line.trim().split(/:(?:Body|LA|RA|TU|DWP|SSWM|APM|Shots|SIZE)/)[0],
      ),
    );

    const turret = block(blk, 'turret');
    if (turret) expect(unit.turretSize).toBe(Number(turret.split(':')[1]));
    if (block(blk, 'exoskeleton')) expect(unit.isExoskeleton).toBe(true);
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it('keeps every mount qualifier of the pinned files', () => {
    const lines = fixtures.flatMap(({ blk }) =>
      [
        ...blk.matchAll(
          /<(?:Point|Squad|Trooper \d) Equipment>(.*?)<\/(?:Point|Squad|Trooper \d) Equipment>/gs,
        ),
      ].flatMap((match) =>
        (match[1] ?? '').split('\n').filter((line) => line.trim()),
      ),
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const [item] = parseMounts([line]);
      if (line.includes(':DWP')) expect(item?.isDWPMounted).toBe(true);
      if (line.includes(':SSWM')) expect(item?.isSquadSupportWeapon).toBe(true);
      if (line.includes(':APM')) expect(item?.isAPMMounted).toBe(true);
      const shots = /:Shots(\d+)#/.exec(line)?.[1];
      if (shots) expect(item?.shots).toBe(Number(shots));
      const size = line.split(':SIZE:')[1];
      if (size) expect(item?.size).toStrictEqual(new Float(Number(size)));
    }
  });

  it('keeps mount metadata and rejects unknown suffixes', () => {
    const items = parseMounts([
      'BAAPMount:LA',
      'BAModularWeaponMount:RA',
      'InfantryAssaultRifle:APM:LA',
      'BABattleClawVibro:RA',
      'Ammo:Body:DWP:SSWM:Shots4#',
      'BACargoLifter:LA:SIZE:2.5',
      'BAGun:TU',
      '  ',
    ]);
    expect(items).toHaveLength(7);
    expect(items[2]?.isAPMMounted).toBe(true);
    expect(items[4]).toMatchObject({
      shots: 4,
      isDWPMounted: true,
      isSquadSupportWeapon: true,
    });
    expect(items[5]?.size).toStrictEqual(new Float(2.5));
    expect(items[6]?.location).toBe('TURRET');
    for (const bad of [
      'Gun:WUT',
      'Ammo:Shotsx#',
      'Tool:SIZE:nan',
      'Tool:SIZE:-1',
      'Gun:LA:RA',
      ':LA',
    ])
      expect(() => parseMounts([bad])).toThrow(SourceError);
  });

  it('takes the first manipulator of each arm', () => {
    // BattleArmor.getManipulator (BattleArmor.java:1820-1828).
    const items = parseMounts([
      'BABattleClaw:LA',
      'BABasicManipulator:LA',
      'BAHeavyBattleClaw:RA',
      'BACargoLifter:RA',
    ]);
    expect(armManipulators(items)).toStrictEqual({
      rightArm: 'BAHeavyBattleClaw',
      leftArm: 'BABattleClaw',
    });
  });

  it.each([
    'BAHeavyBattleClawVibro',
    'BABasicManipulatorMineClearance',
    'BABattleClawMagnets',
  ])('reads the manipulator %s of a pinned file', (name) => {
    const fixture = fixtures.find(({ blk }) => blk.includes(`${name}:`));
    const unit = convert(fixture?.blk ?? '');
    expect(Object.values(unit.manipulators as object)).toContain(name);
  });

  it.each([
    'Name',
    'year',
    'type',
    'Trooper Count',
    'weightclass',
    'chassis',
    'motion_type',
    'cruiseMP',
    'armor',
  ])('rejects a source without <%s>', (name) => {
    expectRejected(without(BODY, name));
    expectRejected(replaced(BODY, name, ''));
  });

  it.each([
    ['Trooper Count', ['0', '7', '4.5']],
    ['weightclass', ['-1', '5', '2.5']],
    ['chassis', ['tripod']],
    ['motion_type', ['None', 'nonsense']],
    ['cruiseMP', ['-1', '1.5', 'oops']],
    ['armor', ['1\n2', '-1', 'oops']],
    ['armor_type', ['', '999', '28.5']],
    ['type', ['Clan Level 1', 'Unknown']],
  ])('rejects bad values of <%s>', (name, values) => {
    for (const value of values) expectRejected(replaced(BODY, name, value));
  });

  it.each([1, 6])('accepts a squad of %d', (squadSize) => {
    const body = replaced(BODY, 'Trooper Count', String(squadSize));
    expect(convert(body)).toMatchObject({ squadSize });
  });

  it('keeps zero movement and applies the Java defaults', () => {
    let body = replaced(BODY, 'cruiseMP', '0');
    for (const name of ['armor_type', 'jumpingMP', 'Model'])
      body = without(body, name);
    expect(convert(body)).toMatchObject({
      model: '',
      movement: { groundMP: 0, jumpMP: 0 },
      armor: { type: 'STANDARD' },
    });
  });

  it('prefers armor_tech_level and leaves out what the source leaves out', () => {
    expect(convert(BODY).armor).toMatchObject({
      sourceTechLevel: Number(block(BODY, 'armor_tech')),
    });
    expect(
      convert(setBlock(BODY, 'armor_tech_level', '5')).armor,
    ).toMatchObject({ sourceTechLevel: 5 });
    expect(
      (
        convert(without(BODY, 'armor_tech')).armor as {
          sourceTechLevel?: number;
        }
      ).sourceTechLevel,
    ).toBeUndefined();
  });

  it('keeps trooper and slotless mounts and adds missing propulsion once', () => {
    const body = without(
      replaced(
        BODY,
        'Trooper 1 Equipment',
        'BABasicManipulatorMineClearance:LA',
      ),
      'slotless_equipment',
    );
    const jets = (text: string) =>
      equipmentOf(text).filter((item) => item.name === 'BAJumpJet').length;
    expect(equipmentOf(body)).toContainEqual(
      expect.objectContaining({
        unitLocation: 'Trooper 1',
        name: 'BABasicManipulatorMineClearance',
      }),
    );
    expect(jets(body)).toBe(1);
    expect(
      jets(setBlock(body, 'slotless_equipment', 'BAJumpJet\nBAJumpJet')),
    ).toBe(2);
    expect(
      equipmentOf(setBlock(body, 'slotless_equipment', 'BAJumpJet:RA:OMNI'))
        .filter((item) => item.unitLocation === 'NONE')
        .map((item) => [item.name, item.location]),
    ).toStrictEqual([['BAJumpJet', 'NONE']]);
  });

  it.each([
    ['Jump', 'JUMP'],
    ['INF_UMU', 'UMU'],
    ['micro-copter', 'VTOL'],
    ['Wheeled', 'WHEELED'],
    ['Tracked', 'TRACKED'],
    ['Motorized', 'MOTORIZED'],
    ['Leg', 'GROUND'],
    ['Glider', 'WIGE'],
  ])('reads the motion %s as %s', (mode, motionType) => {
    expect(convert(replaced(BODY, 'motion_type', mode)).motionType).toBe(
      motionType,
    );
  });

  it('rejects source booleans that do not fit', () => {
    expectRejected(setBlock(BODY, 'exoskeleton', 'maybe'));
    expectRejected(setBlock(BODY, 'clan_exo_without_harjel', 'true'));
  });

  it.each([
    ['Mixed (IS Chassis) Advanced', false],
    ['Mixed (Clan Chassis) Experimental', true],
    ['Clan', true],
  ])('reads the chassis of %s', (type, clanChassis) => {
    const unit = convert(replaced(BODY, 'type', type));
    expect(unit.clanChassis).toBe(clanChassis);
    expect(unit.componentTechBases).toBeUndefined();
  });

  it('reads block names without regard to case', () => {
    const body = without(BODY, 'cruiseMP');
    expect(convert(setBlock(body, 'CRUISEMP', '3')).movement).toMatchObject({
      groundMP: 3,
    });
  });

  it('writes unit and mount quirks only when the source has them', () => {
    // BLKFile.java:218-230.
    const plain = without(without(BODY, 'quirks'), 'weaponQuirks');
    expect(convert(plain).quirks).toBeUndefined();
    expect(convert(plain).weaponQuirks).toBeUndefined();
    const unit = convert(
      setBlock(
        setBlock(plain, 'quirks', 'easy_maintain'),
        'weaponQuirks',
        'accurate:LWG:0:Medium Laser',
      ),
    );
    expect(unit.quirks).toStrictEqual(['easy_maintain']);
    expect(unit.weaponQuirks).toStrictEqual(
      new Map([['LWG:0:Medium Laser', ['accurate']]]),
    );
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it('keeps mount and armor facts to battle armor in the schema', () => {
    const facts = {
      unitLocation: 'Squad',
      isDWPMounted: true,
      isSquadSupportWeapon: true,
      isAPMMounted: true,
      shots: 4,
      size: new Float(2.5),
    };
    for (const unitType of [
      'Vehicle',
      'Support Vehicle',
      'DropShip',
      'Infantry',
    ]) {
      const base = { id: 'scope', unitType };
      expect(validate('unit', base)).toStrictEqual([]);
      for (const [key, value] of Object.entries(facts))
        expect(
          validate('unit', {
            ...base,
            equipment: [{ id: 'gear', location: 'BODY', [key]: value }],
          }),
        ).not.toStrictEqual([]);
      expect(
        validate('unit', {
          ...base,
          armor: { type: 'STANDARD', byArc: { NOSE: 1 }, sourceTechLevel: -1 },
        }),
      ).not.toStrictEqual([]);
    }
  });
});
