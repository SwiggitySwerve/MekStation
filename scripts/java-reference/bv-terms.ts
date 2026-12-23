/**
 * Writes the Java subclasses that record each BV stage of MegaMek's calculators,
 * and checks that the recorded terms add up to the recorded BV again. The
 * generated sources and class files are part of a reference's identity.
 * Port of `java_bv_terms.py`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { JsonObject, JsonValue } from '../unit-conversion/json';

import { jsonNumber } from '../unit-conversion/json';
import {
  CheckError,
  asObject,
  field,
  isClose,
  numberOf,
  truthy,
} from './python-checks';

/** The Java sources and data that Python's folder still holds; they move here when that folder goes. */
export const JAVA_SOURCES = path.join(
  __dirname,
  '../megameklab-conversion/java-reference',
);

/** Term name to the calculator method, the field it changes and the operation. */
const STAGES = Object.entries(
  JSON.parse(
    readFileSync(path.join(JAVA_SOURCES, 'bv-stages.json'), 'utf8'),
  ) as Record<string, [string, string, string]>,
);

export const CALCULATORS = [
  'Mek',
  'CombatVehicle',
  'Aero',
  'DropShip',
  'JumpShip',
  'WarShip',
  'ProtoMek',
  'Infantry',
  'BattleArmor',
] as const;

const LARGE_CRAFT = ['DropShip', 'JumpShip', 'WarShip'];

const INFANTRY_HOOKS = `
int weaponCall=0;
void traceInfantryWeapon(Mounted<?> w,double value) {
    ConvInfantry i=(ConvInfantry)entity;
    String key;
    if(w.getLocation()==ConvInfantry.LOC_FIELD_GUNS) key="fieldGunWeaponBV";
    else {
        int primary=i.getPrimaryWeapon()==null?0:1, secondary=i.getSecondaryWeapon()==null?0:1;
        key=weaponCall<primary?"infantry.primaryWeaponBV":weaponCall<primary+secondary?"infantry.secondaryWeaponBV":"infantry.antiMekWeaponBV";
        weaponCall++;
    }
    terms.merge(key,value,Double::sum);
}
void finishInfantryWeapons() {
    double men=Math.max(0,entity.getOInternal(ConvInfantry.LOC_INFANTRY));
    double primary=terms.getOrDefault("infantry.primaryWeaponBV",0.0), secondary=terms.getOrDefault("infantry.secondaryWeaponBV",0.0);
    double guns=terms.getOrDefault("fieldGunWeaponBV",0.0), anti=terms.getOrDefault("infantry.antiMekWeaponBV",0.0);
    terms.put("primaryBV",men==0?0:primary/men); terms.put("secondaryBV",men==0?0:secondary/men);
    terms.put("fieldGunWeaponBV",guns); terms.put("infantry.antiMekWeaponBV",anti);
    terms.put("infantry.weaponRemainderBV",terms.get("weaponBV")-primary-secondary-guns-anti);
}
`;

const BA_HOOKS = `
final Map<Integer,Map<String,Double>> troopers=new TreeMap<>();
int trooper() {
    try { var f=BattleArmorBVCalculator.class.getDeclaredField("currentTrooper"); f.setAccessible(true); return f.getInt(this); }
    catch(ReflectiveOperationException e) { throw new IllegalStateException(e); }
}
@Override protected void processDefensiveValue() { terms.clear(); super.processDefensiveValue(); }
void snapshotTrooper() {
    var snapshot=new TreeMap<>(terms);
    AssembledAmmo a=assembleAmmo();
    a.ammoMap().forEach((k,v)->snapshot.put("ammo.available."+k,v));
    a.weaponsForExcessiveAmmo().forEach((k,v)->snapshot.put("ammo.cap."+k,v));
    snapshot.put("defensiveValue",defensiveValue); snapshot.put("offensiveValue",offensiveValue); snapshot.put("baseBV",baseBV);
    troopers.put(trooper(),snapshot);
}
@Override protected void reportPossibleWeaponSection(String name,Predicate<Mounted<?>> filter) {
    double old=offensiveValue; super.reportPossibleWeaponSection(name,filter); terms.put("section."+name,offensiveValue-old);
}
@Override protected void processCalculations() {
    troopers.clear(); super.processCalculations();
    double strength=((BattleArmor)entity).getShootingStrength();
    var bases=troopers.values().stream().map(t->t.get("baseBV")).toList();
    double average=bases.stream().distinct().count()==1?bases.getFirst():bases.stream().mapToDouble(Double::doubleValue).sum()/strength;
    terms.put("squad.strength",strength); terms.put("squad.averageBV",average); terms.put("squad.factor",baseBV/average);
    terms.put("summaryModifier",baseBV/(defensiveValue+offensiveValue));
    troopers.forEach((i,t)->t.forEach((k,v)->terms.put("trooper."+i+"."+k,v)));
}
`;

/** The Java source of the recording subclass of one calculator. */
function probeSource(family: string): string {
  const name = `${family}BVCalculator`;
  const code = [
    'package megamek.common.battleValue;',
    'import java.util.*;',
    'import megamek.common.units.Entity;',
    'import megamek.common.units.ConvInfantry;',
    'import megamek.common.battleArmor.BattleArmor;',
    'import megamek.common.equipment.Mounted;',
    'import megamek.common.equipment.MiscType;',
    'import java.util.function.Predicate;',
    `public class Trace${name} extends ${name} {`,
    'public final Map<String,Double> terms = new TreeMap<>();',
    'double arcAmmo = 0;',
    `public Trace${name}(Entity e) throws Exception { super(e);`,
  ];
  if (LARGE_CRAFT.includes(family))
    code.push(
      'var field=LargeAeroBVCalculator.class.getDeclaredField("collectedWeapons");',
      'field.setAccessible(true); field.set(this,new LinkedHashMap<>());',
    );
  code.push('}');
  for (const [key, [method, target, operation]] of STAGES) {
    if (target !== 'defensiveValue' && target !== 'offensiveValue') continue;
    let expression = {
      '+': `${target}-old`,
      '-': `old-${target}`,
      '*': `old==0?1:${target}/old`,
    }[operation];
    if (expression === undefined)
      throw new Error(`Unknown stage operation: ${operation}`);
    if (key === 'speedFactor')
      expression = 'getOffensiveSpeedFactorMultiplier()';
    if (key === 'weaponBV') expression = 'offensiveValue-old-arcAmmo';
    if (key === 'ammoBV') expression = 'offensiveValue-old+arcAmmo';
    const infantryWeapons = family === 'Infantry' && key === 'weaponBV';
    const before = infantryWeapons ? 'weaponCall=0;' : '';
    const after = infantryWeapons ? 'finishInfantryWeapons();' : '';
    code.push(
      `@Override protected void ${method}() { ${before} double old=${target}; super.${method}(); terms.put("${key}",${expression}); ${after} }`,
    );
  }
  code.push(
    '@Override protected double processWeapon(Mounted<?> w, boolean show, boolean add, int count) {',
    'double value=super.processWeapon(w,show,add,count);',
    'if(show && add) { terms.merge("weapon."+entity.getEquipmentNum(w)+"."+entity.getLocationAbbr(w.getLocation())+"."+w.getType().getInternalName(),value,Double::sum);',
    family === 'Infantry' ? 'traceInfantryWeapon(w,value);' : '',
    '}',
    'return value; }',
    '@Override protected void processSummarize() { super.processSummarize();',
    'terms.put("summaryModifier",defensiveValue+offensiveValue==0?1:baseBV/(defensiveValue+offensiveValue));',
    family === 'BattleArmor' ? 'snapshotTrooper();' : '',
    '}',
    '@Override protected void adjustBV() { super.adjustBV();',
    'terms.put("adjustment",adjustedBV-Math.round(baseBV));',
    'AssembledAmmo a=assembleAmmo();',
    'a.ammoMap().forEach((k,v)->terms.put("ammo.available."+k,v));',
    'a.weaponsForExcessiveAmmo().forEach((k,v)->terms.put("ammo.cap."+k,v)); }',
  );
  if (family === 'ProtoMek' || family === 'BattleArmor')
    code.push(
      '@Override protected double offensiveEquipmentBV(MiscType m,int loc) {',
      'double value=super.offensiveEquipmentBV(m,loc);',
      'terms.put("equipment.native."+loc+"."+m.getInternalName(),value); return value; }',
    );
  // The line end that closes a hook block adds no line; the one that opens it adds a blank line.
  if (family === 'Infantry')
    code.push(...INFANTRY_HOOKS.slice(0, -1).split('\n'));
  if (family === 'BattleArmor') code.push(...BA_HOOKS.slice(0, -1).split('\n'));
  if (LARGE_CRAFT.includes(family))
    code.push(
      '@Override protected void processAmmo(int location) { double old=offensiveValue;',
      'super.processAmmo(location); arcAmmo+=offensiveValue-old;',
      'terms.put("ammo.arc."+arcName(location),offensiveValue-old); }',
    );
  return `${[...code, '}'].join('\n')}\n`;
}

/** Writes one recording subclass per calculator and returns their paths. */
export function writeProbes(directory: string): string[] {
  return CALCULATORS.map((family) => {
    const source = path.join(directory, `Trace${family}BVCalculator.java`);
    writeFileSync(source, probeSource(family), 'utf8');
    return source;
  });
}

type Values = Record<string, number>;

/** Replays the stages over the terms: the values that the calculator should have reached. */
function reconstruct(terms: JsonValue, adjusted = true): Values {
  const values: Values = { defensiveValue: 0, offensiveValue: 0 };
  for (const [key, [, target, operation]] of STAGES) {
    const current = values[target];
    if (current === undefined) continue;
    const value = numberOf(field(terms, key));
    if (operation === '*') values[target] = current * value;
    else values[target] = current + (operation === '-' ? -value : value);
  }
  values.baseBV =
    ((values.defensiveValue ?? 0) + (values.offensiveValue ?? 0)) *
    numberOf(field(terms, 'summaryModifier'));
  if (adjusted)
    values.adjustedBV =
      floorHalfUp(values.baseBV) + numberOf(field(terms, 'adjustment'));
  return values;
}

/** `math.floor(value + .5)`, which raises for a value that is not finite. */
function floorHalfUp(value: number): number {
  if (!Number.isFinite(value)) {
    const name = Number.isNaN(value) ? 'NaN' : 'infinity';
    throw new CheckError(`cannot convert float ${name} to integer`);
  }
  return Math.floor(value + 0.5);
}

/** Checks each trooper's terms and the squad's average and factor against the squad BV. */
function checkBattleArmor(terms: JsonObject, base: number): void {
  const strength = numberOf(field(terms, 'squad.strength'));
  if (strength <= 0 || !Number.isInteger(strength))
    throw new CheckError('invalid squad strength');
  const indices = [
    ...new Set(
      Object.keys(terms)
        .filter((key) => key.startsWith('trooper.'))
        .map((key) => Number(key.split('.')[1])),
    ),
  ].sort((left, right) => left - right);
  if (
    indices.length !== strength ||
    indices.some((value, index) => value !== index + 1)
  )
    throw new CheckError('missing trooper trace');
  const bases = indices.map((index) => {
    const prefix = `trooper.${index}.`;
    const trooper = Object.fromEntries(
      Object.entries(terms)
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => [key.slice(prefix.length), value]),
    );
    const values = reconstruct(trooper, false);
    for (const [key, value] of Object.entries(values)) {
      // Python joins the index, a number, to text here, so its own TypeError is the message.
      if (!isClose(value, numberOf(field(trooper, key))))
        throw new CheckError('can only concatenate str (not "int") to str');
    }
    return values.baseBV ?? 0;
  });
  const average =
    new Set(bases).size === 1
      ? (bases[0] ?? 0)
      : bases.reduce((sum, value) => sum + value, 0) / strength;
  const factor = (0.9 + 0.1 * strength) * strength;
  for (const [name, expected] of [
    ['squad.averageBV', average],
    ['squad.factor', factor],
  ] as const) {
    if (!isClose(numberOf(field(terms, name)), expected))
      throw new CheckError(`reconstruction ${name}`);
  }
  if (!isClose(average * factor, base))
    throw new CheckError('reconstruction squad baseBV');
}

function checkRow(row: JsonValue): void {
  const bv = field(row, 'battleValue');
  if (truthy(asObject(bv).termsUnsupported))
    throw new CheckError('unexpected unsupported family');
  const terms = asObject(field(bv, 'terms'));
  // Python names the first bad term in file order, which is the order of the keys.
  for (const [key, value] of Object.entries(terms)) {
    if (!Number.isFinite(numberOf(value)))
      throw new CheckError(`nonfinite ${key}`);
  }
  const values = reconstruct(terms);
  if (String(field(row, 'path')).startsWith('battlearmor/'))
    checkBattleArmor(terms, values.baseBV ?? 0);
  for (const [key, value] of Object.entries(values)) {
    if (
      !Number.isFinite(value) ||
      !isClose(value, numberOf(field(field(bv, 'aggregates'), key)))
    )
      throw new CheckError(`reconstruction ${key}`);
  }
  const total = field(bv, 'total');
  // Python only compares here, so a total that is no number differs and is not a type error.
  const recorded =
    typeof total === 'boolean' ? Number(total) : jsonNumber(total);
  if (floorHalfUp(values.adjustedBV ?? 0) !== recorded)
    throw new CheckError('reconstruction total');
}

/** One entry for each row whose BV terms do not give its recorded BV. */
export function reconstructionErrors(
  rows: readonly JsonValue[],
): { path: JsonValue; error: string }[] {
  return rows.flatMap((row) => {
    try {
      checkRow(row);
      return [];
    } catch (error) {
      if (!(error instanceof CheckError)) throw error;
      return [{ path: field(row, 'path'), error: error.message }];
    }
  });
}
