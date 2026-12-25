import type { ICapitalRecordSheetData } from '@/services/printing/recordsheet/dataExtractors.capital';

import type { PipFill } from '../templateRecordSheetRenderer';

import { BATTLE_VALUE_UNAVAILABLE_TEXT } from '../battleValueText';

/** Presentation bindings only: numerical facts arrive from domain owners. */
export function bindCapital(data: ICapitalRecordSheetData): {
  texts: Record<string, string>;
  pips: PipFill[];
} {
  const row = (label: string) =>
    String(data.crew.find((r) => r.label === label)?.count ?? 0);
  const heat = (arc: string) => {
    const value = data.heatByArc.find((a) => a.arc === arc)?.heat;
    return value === undefined ? 'N/A' : String(value);
  };
  // PrintDropship.getRecordSheetTitle names the hull shape of a DropShip.
  const hull = data.shipType === 'DropShip' ? `${data.motionType} ` : '';
  const collars =
    data.transport.find((r) => r.label === 'Docking Collar')?.count ?? 0;
  const role = data.header.role ?? '';
  const texts: Record<string, string> = {
    title: `${hull}${data.shipType.toUpperCase()} RECORD SHEET`,
    type: data.header.unitName,
    unitType: data.shipType.toUpperCase(),
    fluffName: '',
    tonnage: data.header.tonnage.toLocaleString('en-US'),
    techBase: data.header.techBase,
    // PrintEntity.formatRulesLevel: only the first letter is a capital.
    rulesLevel:
      data.header.rulesLevel.charAt(0) +
      data.header.rulesLevel.slice(1).toLowerCase(),
    role,
    // PrintEntity hides the Role label of a unit without a role.
    labelRole: role ? 'Role:' : '',
    lblBattleArmor: data.sheet.clan ? 'Elementals:' : 'BattleArmor:',
    bv:
      data.bv.scope === 'complete'
        ? `${data.bv.total.toLocaleString('en-US')} (complete)`
        : data.bv.scope === 'defensive-only'
          ? `${data.bv.defensive.toLocaleString('en-US')} (defensive only)`
          : BATTLE_VALUE_UNAVAILABLE_TEXT,
    textSI: String(data.structuralIntegrity ?? 'unavailable'),
    mpWalk: String(data.safeThrust ?? 'unavailable'),
    mpRun: String(data.maxThrust ?? 'unavailable'),
    hsCount: String(data.heatSinkCount ?? 'unavailable'),
    hsCountDouble:
      data.heatCapacity === undefined ||
      data.heatCapacity === data.heatSinkCount
        ? ''
        : `(${data.heatCapacity})`,
    noseHeat: heat('Nose'),
    foreSidesHeat: `${heat('FL')}/${heat('FR')}`,
    aftSidesHeat: `${heat('AL')}/${heat('AR')}`,
    aftHeat: heat('Aft'),
    broadsidesHeat: `${heat('LBS')}/${heat('RBS')}`,
    nCrew: row('Crew'),
    nPassengers: row('Passengers'),
    nMarines: row('Marines'),
    nBattleArmor: row('Battle Armor'),
    nOther: row(
      data.shipType === 'DropShip' ? 'Other Passengers' : 'Other Crew',
    ),
    lifeBoatsEscapePods: `Life Boats/Escape Pods: ${row('Lifeboats')}/${row('Escape Pods')}`,
    textKFDrive: String(data.integrity.kf ?? 'N/A'),
    textSail: String(data.integrity.sail ?? 'N/A'),
    textDockingCollars: String(collars),
    // No crew is assigned to a printed capital ship: the lines stay blank.
    gunnerySkill0: '',
    pilotingSkill0: '',
  };
  const pips: PipFill[] = data.armor.map((a) => ({
    groupId: `armorPips${a.code}`,
    count: a.points,
    className: 'capital-armor-pip',
  }));
  // PrintAero.writeArmorStructureTextFields: "threshold ( armor )".
  for (const a of data.armor)
    texts[`textArmor_${a.code}`] =
      `${data.sheet.thresholds[a.arc]} ( ${a.points} )`;
  for (const [groupId, count] of [
    ['siPips', data.structuralIntegrity],
    ['kfPips', data.integrity.kf],
    ['sailPips', data.integrity.sail],
    ['dcPips', data.shipType === 'DropShip' ? undefined : collars],
  ] as const)
    if (count !== undefined)
      pips.push({ groupId, count, className: 'capital-structure-pip' });
  return { texts, pips };
}
