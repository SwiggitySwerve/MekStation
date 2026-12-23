/** The `motion_type` of a platoon: a movement mode or a beast mount (BLKInfantryFile.java:93-111). */
import {
  INFANTRY_BEAST_SIZE_SPECS,
  INFANTRY_SAMPLE_MOUNTS,
} from '@/utils/construction/infantry/infantryMounts';
import { SPEC_SCUBA } from '@/utils/construction/infantry/libraryMappingHelpers';

import { SourceError, parseFloatText, repr } from '../../python-values';
import { infantryNumber } from './number';

export interface InfantryMotion {
  readonly motionType: string;
  /** The damage divisor of the mount; 1 without one. */
  readonly beastDivisor: number;
  /** The specialization that the motion implies: SCUBA or none. */
  readonly specializations: number;
}

// The app's lookupDeclaredInfantryMotion answers differently; see README.md.
const MOTION_MODES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    leg: 'FOOT',
    jump: 'JUMP',
    motorized: 'MOTORIZED',
    wheeled: 'WHEELED',
    tracked: 'TRACKED',
    hover: 'HOVER',
    vtol: 'VTOL',
    umu: 'UMU',
    submarine: 'SUBMARINE',
    inf_leg: 'FOOT',
    inf_motorized: 'MOTORIZED',
    inf_jump: 'JUMP',
    inf_umu: 'UMU',
    scuba: 'UMU',
    'motorized scuba': 'UMU',
    microcopter: 'VTOL',
    'micro-copter': 'VTOL',
    microlite: 'VTOL',
  }),
);

const CUSTOM_MOUNT_MODES: ReadonlySet<string> = new Set([
  'INF_LEG',
  'INF_MOTORIZED',
  'INF_JUMP',
  'INF_UMU',
  'TRACKED',
  'WHEELED',
  'HOVER',
  'VTOL',
  'SUBMARINE',
  'WIGE',
]);

function beast(beastDivisor: number, mountMode: string): InfantryMotion {
  return {
    motionType: 'BEAST',
    beastDivisor,
    specializations:
      mountMode === 'SUBMARINE' || mountMode === 'INF_UMU' ? SPEC_SCUBA : 0,
  };
}

/** The eleven fields of `Beast:Custom:` (InfantryMount.java:213-261). */
function customMount(text: string, raw: string): InfantryMotion {
  const fields = text.split(',');
  const [, size = '', , , mode = ''] = fields;
  if (
    fields.length !== 11 ||
    !Object.hasOwn(INFANTRY_BEAST_SIZE_SPECS, size) ||
    !CUSTOM_MOUNT_MODES.has(mode)
  )
    throw new SourceError(`Invalid infantry mount: ${repr(raw)}`);
  // Weight (2) and damage divisor (7) may have a fraction.
  for (const index of [2, 3, 5, 6, 7, 8, 9, 10])
    infantryNumber('mount', fields[index], {
      integer: index !== 2 && index !== 7,
    });
  return beast(parseFloatText(fields[7] ?? '') ?? 0, mode);
}

export function infantryMotion(raw: string): InfantryMotion {
  if (raw.startsWith('Beast:')) {
    const mount = raw.slice('Beast:'.length);
    if (mount.startsWith('Custom:'))
      return customMount(mount.slice('Custom:'.length), raw);
    const sample = INFANTRY_SAMPLE_MOUNTS.find(({ name }) => name === mount);
    if (sample) return beast(sample.damageDivisor, sample.movementMode);
  } else {
    const motionType = MOTION_MODES.get(raw.toLowerCase());
    if (motionType !== undefined)
      return {
        motionType,
        beastDivisor: 1,
        specializations:
          motionType === 'SUBMARINE' || motionType === 'UMU' ? SPEC_SCUBA : 0,
      };
  }
  throw new SourceError(`Unsupported infantry motion_type: ${repr(raw)}`);
}
