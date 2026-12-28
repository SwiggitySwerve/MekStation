/**
 * The section cuts of the bodies MekStation models itself: the plain biped
 * planes, refined by the body's own cut file, without the sections the body
 * does not have. The body tests check these cuts, and `bodyCuts.ts` writes
 * them down for the game.
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { defaultBipedSectionCuts } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from './refine';

import { finalizeLimbCuts } from './finalizeLimbCuts';

const HANDS = [S.LEFT_HAND, S.RIGHT_HAND] as const;
const FOREARMS_AND_HANDS = [S.LEFT_FOREARM, S.RIGHT_FOREARM, ...HANDS];

/** What a body does not have, by model id: an arm which ends in a gun or a
 * housing has no hand, and one which is a single cradle no forearm either. */
const MISSING: Readonly<Record<string, readonly S[] | undefined>> = {
  'awesome-original': [S.RIGHT_HAND],
  'centurion-original': [S.RIGHT_HAND],
  'cicada-original': FOREARMS_AND_HANDS,
  'dragon-original': [S.RIGHT_HAND],
  'enforcer-original': HANDS,
  'rifleman-original': FOREARMS_AND_HANDS,
  'stalker-original': FOREARMS_AND_HANDS,
  'valkyrie-original': [S.RIGHT_HAND],
  'vindicator-original': [S.RIGHT_HAND],
  'zeus-original': HANDS,
};

export function measureBodyCuts(
  surfaces: readonly IMiniatureSurface[],
  chassisId: string,
): GalleryTable {
  const missing = MISSING[chassisId] ?? [];
  const sectionCuts = defaultBipedSectionCuts(surfaces).filter(
    (c) => !missing.includes(c.section),
  );
  return finalizeLimbCuts(
    {
      version: 1,
      source: ChassisSource.GALLERY_CANDIDATE,
      configuration: MechConfiguration.BIPED,
      chassisId,
      sections: sectionCuts.map((c) => c.section),
      joints: [],
      hardpoints: [],
      sectionCuts,
    },
    surfaces,
    [],
    [],
    () => [],
  ).table;
}
