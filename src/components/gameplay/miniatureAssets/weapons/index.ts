/**
 * Reviewed weapon module styles, keyed as `family[.variant].sN[.rN]`.
 * Each module is authored in native units with its plug at the origin,
 * the bore along +Y and +Z up. Both detail levels share that plug.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { Sculpt } from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { fieldGun } from './artillery';
import { autocannon, gauss, rotary } from './ballistic';
import { FLAMER_VARIANTS } from './flamers';
import { laser, mg, ppc, type IModuleOptions } from './guns';
import { LASER_VARIANTS } from './laserVariants';
import { MACHINE_GUN_VARIANTS } from './machineGuns';
import { PPC_VARIANTS } from './ppcVariants';
import { pulse } from './pulse';
import { grenade, mortar, rack } from './racks';
import { arrow, flamer, rocket, streak } from './special';
import { isModuleStyle, parseStyle, type ModuleStyle } from './styles';

export {
  MODULE_REVISION,
  MODULE_STYLES,
  isModuleStyle,
  parseStyle,
  type IStyleParts,
  type ModuleStyle,
} from './styles';

type Generator = (f: Sculpt, o: IModuleOptions) => void;

/** Variants drawn by their own generator; any other variant keeps the
 * family generator, so reviewed styles take exactly their reviewed path. */
const withVariants =
  (base: Generator, variants: Readonly<Record<string, Generator>>): Generator =>
  (f, o) =>
    (o.variant !== undefined && Object.hasOwn(variants, o.variant)
      ? variants[o.variant]
      : base)(f, o);

const generators: Record<string, Generator> = {
  laser: withVariants(laser, LASER_VARIANTS),
  ppc: withVariants(ppc, PPC_VARIANTS),
  pulse,
  'machine-gun': withVariants(mg, MACHINE_GUN_VARIANTS),
  missile: rack,
  autocannon,
  gauss,
  rotary,
  flamer: withVariants(flamer, FLAMER_VARIANTS),
  streak,
  rocket: withVariants(rocket, { grenade }),
  artillery: withVariants(fieldGun, { 'arrow-iv': arrow, mortar }),
};

type ModuleFit = Pick<IModuleOptions, 'recessedNozzle'>;

/** Author any style a family generator draws for review. The builder
 * and the contract accept registered styles. */
export function sculptCandidate(
  f: Sculpt,
  style: string,
  fit?: ModuleFit,
): void {
  const { family, ...options } = parseStyle(style);
  const generate = generators[family];
  if (!generate) throw Error('No weapon generator for ' + style);
  generate(f, fit ? { ...options, ...fit } : options);
}

/** Author one module into a sculpture frame. */
export function sculptModule(
  f: Sculpt,
  style: ModuleStyle,
  fit?: ModuleFit,
): void {
  if (!isModuleStyle(style)) throw Error('Unreviewed weapon module ' + style);
  sculptCandidate(f, style, fit);
}
