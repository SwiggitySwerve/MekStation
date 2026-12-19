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

export const MODULE_STYLES = [
  'laser.s1',
  'laser.s2',
  'laser.s3',
  'laser.er.s1',
  'laser.er.s2',
  'laser.er.s3',
  'ppc.s2',
  'ppc.er.s2',
  'ppc.snub.s2',
  'ppc.light.s1',
  'ppc.heavy.s3',
  'machine-gun.s1',
  'missile.lrm.s1.r5',
  'missile.lrm.s2.r10',
  'missile.lrm.s2.r15',
  'missile.lrm.s3.r20',
  'missile.srm.s1.r2',
  'missile.srm.s1.r4',
  'missile.srm.s1.r6',
  'pulse.s1',
  'pulse.s2',
  'pulse.s3',
  'pulse.x-pulse.s2',
  'gauss.s2',
  'gauss.ap.s1',
  'gauss.light.s1',
  'gauss.heavy.s3',
  'autocannon.s1.r2',
  'autocannon.s1.r5',
  'autocannon.s2.r10',
  'autocannon.s3.r20',
  'autocannon.lb-x.s2.r10',
  'rotary.s1.r2',
  'rotary.s1.r5',
  'flamer.s1',
  'streak.srm.s1.r2',
  'streak.srm.s1.r4',
  'streak.srm.s1.r6',
  'rocket.s2.r10',
  'rocket.s2.r15',
  'rocket.s3.r20',
  'artillery.arrow-iv.s3',
  // Added by the module lane, 2026-12-18; sheets in .review/mount-rollout-20261218/modules.
  'missile.mml.s1.r3',
  'missile.mml.s1.r5',
  'missile.mrm.s2.r10',
  'missile.thunderbolt.s1.r5',
  'machine-gun.ams.s1',
  'machine-gun.light.s1',
  'machine-gun.heavy.s1',
  'machine-gun.array.s2',
  'autocannon.ultra.s1.r5',
  'autocannon.ultra.s2.r10',
  'ppc.plasma.s2',
  'pulse.er.s2',
  'laser.heavy.s2',
  'laser.improved-heavy.s2',
  'missile.mml.s2.r7',
  'missile.mml.s2.r9',
  'missile.mrm.s3.r20',
  'missile.mrm.s3.r30',
  'missile.mrm.s3.r40',
  'missile.thunderbolt.s2.r10',
  'missile.thunderbolt.s2.r15',
  'missile.thunderbolt.s3.r20',
  'autocannon.lb-x.s1.r2',
  'autocannon.lb-x.s1.r5',
  'autocannon.lb-x.s3.r20',
  'autocannon.ultra.s1.r2',
  'autocannon.ultra.s3.r20',
  'ppc.plasma.s3',
  'ppc.emp.s3',
  'laser.heavy.s1',
  'laser.heavy.s3',
  'laser.improved-heavy.s1',
  'laser.improved-heavy.s3',
  'pulse.x-pulse.s1',
  'pulse.x-pulse.s3',
  'pulse.er.s1',
  'pulse.er.s3',
  'missile.narc.s1',
  'missile.atm.s1.r3',
  'missile.atm.s1.r6',
  'missile.atm.s2.r9',
  'missile.atm.s2.r12',
  'missile.torpedo.s1.r4',
  'missile.torpedo.s1.r5',
  'missile.torpedo.s1.r6',
  'missile.torpedo.s2.r10',
  'missile.torpedo.s2.r15',
  'missile.extended.s2.r10',
  'missile.extended.s2.r15',
  'missile.extended.s3.r20',
  'streak.lrm.s1.r5',
  'streak.lrm.s2.r10',
  'streak.lrm.s2.r15',
  'streak.lrm.s3.r20',
  'laser.blazer.s3',
  'laser.re-engineered.s1',
  'laser.re-engineered.s2',
  'laser.re-engineered.s3',
  'laser.vsp.s1',
  'laser.vsp.s2',
  'laser.vsp.s3',
  'laser.ams.s1',
  'laser.bombast.s2',
  'gauss.magshot.s1',
  'gauss.hyper.s2.r20',
  'gauss.hyper.s3.r30',
  'gauss.silver-bullet.s2',
  'gauss.improved-heavy.s3',
  'flamer.er.s1',
  'flamer.fluid.s1',
  'flamer.heavy.s2',
  'autocannon.light.s1.r5',
  'autocannon.light.s1.r2',
  'autocannon.hyper-velocity.s2.r10',
  'autocannon.proto.s1.r4',
  'autocannon.s3',
  'artillery.s3',
  'artillery.s2',
  'artillery.mortar.s2.r4',
  'rocket.grenade.s1',
] as const;
export type ModuleStyle = (typeof MODULE_STYLES)[number];

/** Every module has revision 1 of the shared weapon plug. */
export const MODULE_REVISION = 1;

export function isModuleStyle(value: unknown): value is ModuleStyle {
  return (MODULE_STYLES as readonly unknown[]).includes(value);
}

export interface IStyleParts extends IModuleOptions {
  readonly family: string;
}

export function parseStyle(style: string): IStyleParts {
  const [family, ...tags] = style.split('.');
  const size = Number(tags.find((k) => /^s\d$/.test(k))!.slice(1));
  const rating = tags.find((k) => /^r\d+$/.test(k));
  const variant = tags.find((k) => !/^([rs])\d+$/.test(k));
  return {
    family,
    size,
    ...(rating ? { rating: Number(rating.slice(1)) } : {}),
    ...(variant ? { variant } : {}),
  };
}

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

/** Author any style a family generator draws, registered or not. Review
 * tooling only; the builder and the contract accept registered styles. */
export function sculptCandidate(f: Sculpt, style: string): void {
  const { family, ...options } = parseStyle(style);
  const generate = generators[family];
  if (!generate) throw Error('No weapon generator for ' + style);
  generate(f, options);
}

/** Author one module into a sculpture frame. */
export function sculptModule(f: Sculpt, style: ModuleStyle): void {
  if (!isModuleStyle(style)) throw Error('Unreviewed weapon module ' + style);
  sculptCandidate(f, style);
}
