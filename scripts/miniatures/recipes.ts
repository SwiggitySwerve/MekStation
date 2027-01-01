/**
 * The offline source allowlist. Names and matching stock IDs are reviewed
 * here once, never inferred from free text in the browser.
 */
import { z } from 'zod';

import type { WorkshopEntry } from '@/components/gameplay/miniatureWorkshop/catalog';

import { boardScaleFactor } from '@/components/gameplay/battleMiniatures/boardScale';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { IModelTreatment, IPaintRegion } from './convert';

import { proceduralPaint } from './bodies/proceduralPaint';
import { partFinishes } from './bodies/sculpted';
import { SCULPTED } from './bodies/sculptedBodies';
import sources from './sources.json';

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const number = z.number().finite();
const pair = z.tuple([number, number]);
const treatment = z.strictObject({
  forward: z.enum(['+x', '-x', '+y', '-y']),
  waist: number.gt(0).lt(100),
  rigid: z.literal(true).optional(),
  baseTriangles: z.int().positive().optional(),
  pivot: pair.optional(),
  yaw: number.optional(),
  baseTop: number.optional(),
  plinthTop: number.optional(),
  useSourceOrigin: z.boolean().optional(),
  arms: pair.optional(),
  armForward: number.optional(),
  reachingArms: pair.optional(),
  fusedArms: pair.optional(),
  cockpit: z.tuple([number, number, number, number.positive(), number]),
  panels: z
    .array(z.tuple([z.enum(M), number, number, number, number, number, number]))
    .optional(),
});
const text = z.string().trim().min(1);
const input = z.strictObject({
  original: text.regex(/^[^/\\]+\.stl$/i),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const recipe = z.strictObject({
  referenceId: text,
  default: slug.optional(),
  source: z.strictObject({
    title: text,
    author: text,
    /** Whose design `author` adapted, where the source says so. */
    originalAuthor: text.optional(),
    listing: z.url().startsWith('https://'),
    license: z.url().startsWith('https://creativecommons.org/'),
    /** The source of an adaptation states other terms than `license`. */
    licenseCovers: z.literal('changes').optional(),
    note: text.optional(),
  }),
  treatment,
  models: z
    .array(
      input.extend({
        id: slug,
        name: text,
        /** Built without any guns. A held tool such as a hatchet may be
         * modelled: it is still cut free and put back. */
        bare: z.literal(true).optional(),
        /** Alternative arm or cockpit configuration within this stock profile. */
        automaticFor: z.array(text).nonempty().optional(),
        /** Hash of the reviewed armor.json alongside this body and parts.json. */
        stockArmor: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        designId: text.optional(),
        yUp: z.boolean().optional(),
        alignment: treatment
          .pick({
            waist: true,
            pivot: true,
            yaw: true,
            cockpit: true,
            arms: true,
            reachingArms: true,
          })
          .partial()
          .optional(),
        attachment: input
          .extend({ offset: z.tuple([number, number, number]) })
          .optional(),
      }),
    )
    .nonempty(),
});
// One maker listing can include several independently selectable chassis.
// Share credit and defaults for the frame treatment, never variant IDs.
const listing = recipe.extend({
  additionalBodies: z
    .array(
      recipe.omit({ source: true }).extend({ treatment: treatment.optional() }),
    )
    .optional(),
});
export type IRecipe = z.infer<typeof recipe> & { readonly sourceId: string };
export function readRecipes(): IRecipe[] {
  return z
    .array(listing)
    .nonempty()
    .parse(sources)
    .flatMap(({ additionalBodies, ...main }) => {
      const sourceId = main.models[0].id;
      return [
        { ...main, sourceId },
        ...(additionalBodies ?? []).map((body) => ({
          ...body,
          treatment: body.treatment ?? main.treatment,
          source: main.source,
          sourceId,
        })),
      ];
    });
}

/** @spec docs/miniature-weapon-mounts.md
 * Each stock armor needs a design to fit. The shared default gets the
 * designs left after collecting all alternate assignments for its profile. */
export function checkRecipes(
  recipes: readonly IRecipe[],
  entries: readonly WorkshopEntry[],
): Map<string, WorkshopEntry> {
  const roster = new Map(entries.map((entry) => [entry.id, entry]));
  const defaults = new Set<string>();
  const armorDefaults = new Map<string, readonly string[]>();
  const assigned = new Set<string>();
  const models = new Set<string>();
  const designs = new Set<string>();
  for (const row of recipes) {
    const { referenceId, models: versions } = row;
    const body = roster.get(referenceId);
    if (!body?.variantIds?.includes(referenceId))
      throw Error('Missing stock body ' + referenceId);
    if (row.default) {
      if (
        defaults.has(referenceId) ||
        !versions.some((m) => m.id === row.default)
      )
        throw Error('Ambiguous or missing default for ' + referenceId);
      defaults.add(referenceId);
      if (versions.some((m) => m.id === row.default && m.stockArmor))
        armorDefaults.set(referenceId, body.variantIds);
    }
    for (const entry of versions) {
      const { id, designId } = entry;
      if (
        entry.stockArmor &&
        (!entry.bare ||
          entry.attachment ||
          entry.yUp ||
          designId ||
          row.source.author !== 'MekStation')
      )
        throw Error('Stock armor requires an original unarmed body ' + id);
      if (models.has(id)) throw Error('Duplicate miniature ' + id);
      models.add(id);
      if (entry.stockArmor && id !== row.default && !entry.automaticFor)
        throw Error('Missing automatic assignments for alternate armor ' + id);
      if (entry.automaticFor) {
        if (
          !entry.stockArmor ||
          id === row.default ||
          !entry.automaticFor.length
        )
          throw Error(
            'Expected alternate armor for automatic assignment ' + id,
          );
        for (const design of entry.automaticFor) {
          if (!body.variantIds.includes(design) || assigned.has(design))
            throw Error('Invalid or duplicate automatic assignment ' + design);
          assigned.add(design);
        }
      }
      if (!designId) continue;
      if (!body.variantIds.includes(designId) || designs.has(designId))
        throw Error(
          'Invalid or duplicate design ' + designId + ' in ' + referenceId,
        );
      designs.add(designId);
    }
  }
  for (const row of recipes) {
    if (!defaults.has(row.referenceId))
      throw Error('Missing default for ' + row.referenceId);
    if (
      row.models.some((m) => m.automaticFor) &&
      !armorDefaults.has(row.referenceId)
    )
      throw Error(
        'Automatic assignments need a shared armor default for ' +
          row.referenceId,
      );
  }
  for (const [referenceId, variants] of armorDefaults)
    if (variants.every((id) => assigned.has(id)))
      throw Error('No design left for the shared armor default ' + referenceId);
  return roster;
}

/** Mirrored panels are specified as material, x span, y span and z span.
 * The cockpit uses x centre, front threshold, visor height, half width and
 * shell half height. Negative half heights select a recessed glass strip. */
function markings({
  panels,
  cockpit,
  waist,
}: IRecipe['treatment']): IPaintRegion[] {
  const [x, y, z, w, shell] = cockpit;
  const h = Math.abs(shell);
  const eye = (
    material: M,
    width: number,
    floor: number,
    top: number,
    depth: number,
  ): IPaintRegion => ({
    material,
    min: [x - width, depth, floor],
    max: [x + width, 125, top],
  });
  const regions: IPaintRegion[] = [
    eye(M.Eye, w * 0.8, z - 1.3, z + 1.1, y + (shell > 0 ? 3 : 0)),
    eye(shell > 0 ? M.Helmet : M.Frame, w, z - h, z + h, y),
    eye(M.Trim, w * 1.24, z + h, z + h + 2.5, y - 2),
  ];
  function panel(
    material: M,
    left: number,
    right: number,
    back: number,
    front: number,
    low: number,
    high: number,
  ) {
    if (left > right || back > front || low > high)
      throw Error('Invalid paint panel');
    regions.push({
      material,
      min: [left, back, low],
      max: [right, front, high],
      both: true,
    });
  }
  for (const p of panels ?? []) panel(...p);
  // Recess the turntable, knee and ankle hardware. Keep the large surfaces
  // in team paint and pick out the raised upper edges and forward barrels.
  panel(M.Frame, 0, 20, -40, 35, waist - 3.5, waist + 2);
  panel(M.Frame, 0, 130, -150, 150, 0, 2.6);
  panel(M.Weapon, 0, 130, -150, 150, 8, 12);
  panel(M.Frame, 4, 68, -65, 65, waist * 0.49, waist * 0.55);
  panel(M.Weapon, 13, 120, 21, 150, waist - 19, 97);
  if (waist + 4 < 80) panel(M.Frame, 0, 38, -150, -20, waist + 4, 80);
  panel(M.Trim, 8, 80, -45, 50, 75, 81);
  panel(M.Weapon, 19, 85, -55, 60, waist + 4, waist + 12);
  panel(M.Trim, 0, 85, -40, 55, waist * 0.61, waist * 0.68);
  return regions;
}
export function modelTreatment(
  row: IRecipe,
  tonnage: number,
  entry: IRecipe['models'][number],
): IModelTreatment {
  const { cockpit, panels, ...frame } = {
    ...row.treatment,
    ...entry.alignment,
  };
  const sculpted =
    proceduralPaint(entry) ??
    Object.values(SCULPTED).find((body) => body.sha256 === entry.sha256);
  // Keep the furthest vertex inside its own hex at any camera heading.
  // Legs, arms and weapons share the same uniform conversion factor.
  const radius =
    Math.min(34.3, 17 + tonnage * 0.25) / boardScaleFactor(tonnage);
  return {
    ...frame,
    paint: markings({ ...frame, cockpit, panels }),
    height: Math.min(54, 44 + tonnage * 0.1),
    radius,
    ...(sculpted && {
      keepFaces: sculpted.keepFaces,
      boardParts: sculpted.boardParts,
      repairs: sculpted.repairs,
      vertexFinishes: (mesh, remap) => partFinishes(sculpted, mesh, remap),
    }),
  };
}
