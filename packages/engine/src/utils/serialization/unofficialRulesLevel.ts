/**
 * MegaMek's level 5, Unofficial, which the editor's `rulesLevel` holds as
 * Standard (`mapRulesLevel` in componentMappers.ts). The loaded source keeps
 * the word, the editor shows it and the save writes it back while the stored
 * level is unchanged.
 */
import type { IUnitPublication } from '@/types/unit/UnitPublication';
import type { SourceRulesLevel } from '@/utils/construction/unitTechnologyDecoder';

import {
  ALL_RULES_LEVELS,
  RULES_LEVEL_TAGS,
  RulesLevel,
} from '@/types/enums/RulesLevel';
import {
  ALL_SOURCE_RULES_LEVELS,
  UNOFFICIAL_RULES_LEVEL,
} from '@/utils/construction/unitTechnologyDecoder';

export interface IRulesLevelSource {
  readonly rulesLevel?: RulesLevel;
  readonly leftUnofficial?: true;
  readonly librarySource?: { readonly rulesLevel?: string };
  readonly sourcePublication?: IUnitPublication;
  readonly bvContext?: {
    readonly source: { readonly rulesLevel?: string };
    readonly types: { readonly rulesLevel?: RulesLevel };
  };
}

/** The word the design was loaded with and the editor level that stands for
 * it. BattleMechs keep them in `bvContext`, personnel and ProtoMeks in
 * `librarySource`, vehicles and aircraft in `sourcePublication`. */
function loadedRulesLevel({
  bvContext,
  librarySource,
  sourcePublication,
}: IRulesLevelSource): { tag?: string; level?: RulesLevel } {
  if (bvContext)
    return {
      tag: bvContext.source.rulesLevel,
      level: bvContext.types.rulesLevel,
    };
  if (librarySource)
    return { tag: librarySource.rulesLevel, level: RulesLevel.STANDARD };
  return {
    tag: sourcePublication?.rulesTag,
    level: sourcePublication?.rulesLevel,
  };
}

/** Whether the design was loaded as Unofficial, whatever it is set to now. */
export function isSourceUnofficial(unit: IRulesLevelSource): boolean {
  return loadedRulesLevel(unit).tag === 'UNOFFICIAL';
}

/** Whether the design was loaded as Unofficial and no other level was picked
 * since. */
export function isStillUnofficial(unit: IRulesLevelSource): boolean {
  return (
    isSourceUnofficial(unit) &&
    !unit.leftUnofficial &&
    unit.rulesLevel === loadedRulesLevel(unit).level
  );
}

/** The levels the editor offers: Unofficial only for a design loaded as such. */
export function offeredRulesLevels(
  unit: IRulesLevelSource,
): readonly SourceRulesLevel[] {
  return isSourceUnofficial(unit) ? ALL_SOURCE_RULES_LEVELS : ALL_RULES_LEVELS;
}

/** The level the editor shows. */
export function shownRulesLevel(
  unit: IRulesLevelSource & { readonly rulesLevel: RulesLevel },
): SourceRulesLevel {
  return isStillUnofficial(unit) ? UNOFFICIAL_RULES_LEVEL : unit.rulesLevel;
}

/**
 * The state change for the level the player picked. Unofficial is the loaded
 * level again. Picking the level that stands for Unofficial means that level
 * itself: a BattleMech keeps the loaded word and notes the pick beside it, where
 * undo and the save state see it; the other families replace the word. Every
 * other pick only sets the level.
 */
export function pickedRulesLevelPatch(
  unit: IRulesLevelSource,
  choice: SourceRulesLevel,
): IRulesLevelSource {
  const { level } = loadedRulesLevel(unit);
  if (unit.bvContext)
    return {
      rulesLevel: choice === UNOFFICIAL_RULES_LEVEL ? level : choice,
      leftUnofficial:
        isSourceUnofficial(unit) && choice === level ? true : undefined,
    };
  if (choice === UNOFFICIAL_RULES_LEVEL) return { rulesLevel: level };
  if (!isSourceUnofficial(unit) || choice !== level)
    return { rulesLevel: choice };
  const tag = RULES_LEVEL_TAGS[choice];
  const { librarySource, sourcePublication } = unit;
  if (librarySource)
    return {
      rulesLevel: choice,
      librarySource: { ...librarySource, rulesLevel: tag },
    };
  return {
    rulesLevel: choice,
    sourcePublication: { ...sourcePublication, rulesTag: tag },
  };
}
