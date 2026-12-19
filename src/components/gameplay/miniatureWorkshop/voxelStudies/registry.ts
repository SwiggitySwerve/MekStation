/** Exact recipe identity is shared by the gallery and the unsaved editor.
 * A similarly named stock body or a custom fallback must not inherit a study.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMechPart } from '../../tabletop/mechKitParts';

import { STUDY } from '../recipe';
import { archerStudy } from './archer';
import { atlasStudy } from './atlas';
import { awesomeStudy } from './awesome';
import { battlemasterStudy } from './battlemaster';
import { catapultStudy } from './catapult';
import { griffinStudy } from './griffin';
import { hunchbackStudy } from './hunchback';
import { jennerStudy } from './jenner';
import { kingCrabStudy } from './kingCrab';
import { locustStudy } from './locust';
import { marauderStudy } from './marauder';
import { phoenixHawkStudy } from './phoenixHawk';
import { riflemanStudy } from './rifleman';
import { shadowHawkStudy } from './shadowHawk';
import { thunderboltStudy } from './thunderbolt';
import { urbanmechStudy } from './urbanmech';
import { warhammerStudy } from './warhammer';
import { wolverineStudy } from './wolverine';

type Builder = (fittings: boolean) => readonly IMechPart[];
export const studyBuilders: ReadonlyMap<string, Builder> = new Map<
  string,
  Builder
>([
  [STUDY.archer, archerStudy],
  [STUDY.atlas, atlasStudy],
  [STUDY.awesome, awesomeStudy],
  [STUDY.battlemaster, battlemasterStudy],
  [STUDY.catapult, catapultStudy],
  [STUDY.griffin, griffinStudy],
  [STUDY.hunchback, hunchbackStudy],
  [STUDY.jenner, jennerStudy],
  [STUDY.kingCrab, kingCrabStudy],
  [STUDY.locust, locustStudy],
  [STUDY.marauder, marauderStudy],
  [STUDY.phoenixHawk, phoenixHawkStudy],
  [STUDY.rifleman, riflemanStudy],
  [STUDY.shadowHawk, shadowHawkStudy],
  [STUDY.thunderbolt, thunderboltStudy],
  [STUDY.urbanmech, urbanmechStudy],
  [STUDY.warhammer, warhammerStudy],
  [STUDY.wolverine, wolverineStudy],
]);
