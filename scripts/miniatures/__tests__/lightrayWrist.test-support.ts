/**
 * The Lightray replacements which have no place under the right wrist.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons/styles';

// At table size these launchers reach the palm from every drop within one
// wrist radius.
const RACKS = [
  'missile.lrm.s2.r15',
  'missile.lrm.s3.r20',
  'missile.mrm.s3.r20',
  'missile.mrm.s3.r30',
  'missile.mrm.s3.r40',
  'missile.atm.s2.r9',
  'missile.atm.s2.r12',
  'missile.torpedo.s2.r10',
  'missile.torpedo.s2.r15',
  'missile.extended.s2.r15',
  'missile.extended.s3.r20',
  'streak.lrm.s2.r15',
  'streak.lrm.s3.r20',
];
// The studio sculpt has one more: the large rocket pod.
export const NO_WRIST_FIT: Record<MountLevel, readonly string[]> = {
  [MountLevel.Studio]: [...RACKS, 'rocket.s3.r20'],
  [MountLevel.Board]: RACKS,
};

export const wristIssues = (level: MountLevel): string[] =>
  MODULE_STYLES.filter((s) => NO_WRIST_FIT[level].includes(s)).map(
    (s) => 'wrist-clearance:ra-front@' + s,
  );
