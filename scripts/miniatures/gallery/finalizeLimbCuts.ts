import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { GalleryTable } from './refine';

import { archerCutLeftovers } from './archerCutLeftovers';
import { atlasDishCuts } from './atlasDishCuts';
import { awesomeCuts } from './awesomeCuts';
import { bansheeCuts } from './bansheeCuts';
import { battleMasterCuts } from './battleMasterCuts';
import { centurionCuts } from './centurionCuts';
import { cicadaCuts } from './cicadaCuts';
import { clintHipCrownCuts } from './clintHipCrownCuts';
import { commandoCuts } from './commandoCuts';
import { crusaderCuts } from './crusaderCuts';
import { cyclopsCuts } from './cyclopsCuts';
import { dervishTorsoCuts } from './dervishTorsoCuts';
import { dragonCuts } from './dragonCuts';
import { enforcerCuts } from './enforcerCuts';
import { grasshopperCuts } from './grasshopperCuts';
import { griffinCuts } from './griffinCuts';
import { hatchetmanCuts } from './hatchetmanCuts';
import { hunchbackCuts } from './hunchbackCuts';
import { jagermechTorsoCuts } from './jagermechTorsoCuts';
import { jagermechWaistTrim } from './jagermechWaistTrim';
import { jennerArmCuts } from './jennerArmCuts';
import { jumpArmCuts } from './jumpArmCuts';
import { jumpLegCuts } from './jumpLegCuts';
import { lightLegCuts } from './lightLegCuts';
import { locustHipCuts } from './locustHipCuts';
import { marauderJointCuts } from './marauderJointCuts';
import { mediumArmCuts } from './mediumArmCuts';
import { mediumLegCuts } from './mediumLegCuts';
import { orionCuts } from './orionCuts';
import { phoenixHawkCuts } from './phoenixHawkCuts';
import { quickdrawCuts } from './quickdrawCuts';
import { refinedHipCuts } from './refinedHipCuts';
import { refinedShoulderCuts } from './refinedShoulderCuts';
import { riflemanCuts } from './riflemanCuts';
import { spiderCuts } from './spiderCuts';
import { stalkerCuts } from './stalkerCuts';
import { valkyrieCuts } from './valkyrieCuts';
import { vindicatorCuts } from './vindicatorCuts';
import { waistTrimCuts } from './waistTrimCuts';
import { warhammerLegCuts } from './warhammerLegCuts';
import { warhammerShoulderCuts } from './warhammerShoulderCuts';
import { whitworthLegCuts } from './whitworthLegCuts';
import { zeusCuts } from './zeusCuts';

interface IFinalLimbCuts {
  readonly table: GalleryTable;
  readonly sectionIssues: string[];
  readonly adjustedCuts: readonly SectionId[];
}

/** Refine damage only after the final socket has been measured on the
 * intact print. Recheck the complete cut set, including both arm and leg
 * corrections on the same body, without changing an attachment frame. */
export function finalizeLimbCuts(
  table: GalleryTable,
  surfaces: readonly IMiniatureSurface[],
  sectionIssues: string[],
  adjustedCuts: readonly SectionId[],
  checkSections: (table: GalleryTable) => string[],
): IFinalLimbCuts {
  const original = table.sectionCuts;
  if (!original?.length) return { table, sectionIssues, adjustedCuts };
  let cuts = original;
  for (const adjust of [
    refinedHipCuts,
    lightLegCuts,
    locustHipCuts,
    jumpLegCuts,
    jumpArmCuts,
    jennerArmCuts,
    mediumLegCuts,
    clintHipCrownCuts,
    commandoCuts,
    mediumArmCuts,
    refinedShoulderCuts,
    riflemanCuts,
    spiderCuts,
    warhammerLegCuts,
    marauderJointCuts,
    whitworthLegCuts,
    atlasDishCuts,
    warhammerShoulderCuts,
    waistTrimCuts,
    archerCutLeftovers,
    orionCuts,
    jagermechTorsoCuts,
    jagermechWaistTrim,
    awesomeCuts,
    bansheeCuts,
    battleMasterCuts,
    centurionCuts,
    cicadaCuts,
    crusaderCuts,
    dragonCuts,
    enforcerCuts,
    grasshopperCuts,
    griffinCuts,
    hatchetmanCuts,
    hunchbackCuts,
    phoenixHawkCuts,
    quickdrawCuts,
    stalkerCuts,
    valkyrieCuts,
    vindicatorCuts,
    zeusCuts,
    dervishTorsoCuts,
    cyclopsCuts,
  ])
    cuts = adjust(table.chassisId, surfaces, cuts);
  if (cuts === original) return { table, sectionIssues, adjustedCuts };
  const final = { ...table, sectionCuts: cuts };
  const changed = new Set(adjustedCuts);
  for (const cut of cuts) if (!original.includes(cut)) changed.add(cut.section);
  for (const cut of original) if (!cuts.includes(cut)) changed.add(cut.section);
  return {
    table: final,
    sectionIssues: checkSections(final),
    adjustedCuts: [...changed],
  };
}
