/** Battle Armor BLK documents shared by the mass and critical-slot suites. */

import { BlkParserService } from '@/services/conversion/BlkParserService';

const parser = new BlkParserService();

function parseBlkText(text: string) {
  const parsed = parser.parse(text);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  return parsed.data.document;
}

/** A BattleArmor BLK of the given build year; caller tags override the defaults. */
export function parseBattleArmorTags(
  year: string,
  tags: Record<string, string>,
) {
  return parseBlkText(
    Object.entries({
      UnitType: 'BattleArmor',
      Name: 'Fixture BA',
      year,
      ...tags,
    })
      .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
      .join('\n'),
  );
}

/** An IS Light biped whose suits each weigh `targetTrooperKg`. */
export function makeLightBlk(
  targetTrooperKg: number,
  trooperCount = 4,
  extraTrooper1Kg = 0,
) {
  // IS Light biped Leg cruiseMP=1 -> structure 100 kg, 6 pts IS Standard armor (type 28, tech 1) -> 6 * 50 = 300 kg.
  // Mission Equipment Storage:Body:SIZE:<kg> -> exact kg via roundWeightToNearestKg(size / 1000)
  const storageKg = targetTrooperKg - 400;
  const lines = [
    '<UnitType>\nBattleArmor\n</UnitType>',
    '<Name>\nSuit Precision Fixture\n</Name>',
    '<year>\n3064\n</year>',
    '<type>\nIS Level 2\n</type>',
    '<motion_type>\nLeg\n</motion_type>',
    '<cruiseMP>\n1\n</cruiseMP>',
    '<jumpingMP>\n0\n</jumpingMP>',
    '<armor_type>\n28\n</armor_type>',
    '<armor_tech>\n1\n</armor_tech>',
    '<armor>\n6\n</armor>',
    `<Trooper Count>\n${trooperCount}\n</Trooper Count>`,
    '<weightclass>\n1\n</weightclass>',
    '<chassis>\nbiped\n</chassis>',
    `<Squad Equipment>\nMission Equipment Storage:Body:SIZE:${storageKg}\n</Squad Equipment>`,
  ];
  if (extraTrooper1Kg > 0) {
    lines.push(
      `<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:${extraTrooper1Kg}\n</Trooper 1 Equipment>`,
    );
  }
  return parseBlkText(lines.join('\n'));
}
