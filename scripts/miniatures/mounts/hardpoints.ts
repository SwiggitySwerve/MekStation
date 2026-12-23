/**
 * Generate per-chassis hardpoint tables for prepared weapon-mount bodies from
 * `bodies/*.json`, the reviewed `seatSections.json` map, and `bodyCuts.json`
 * (calibrated section cuts, seat roles, empty-port covers, and custom seats).
 * Changes no recipe, approval or digest.
 *
 *   hardpoints.ts          write `preparedHardpoints.json`
 *   hardpoints.ts --check  verify `preparedHardpoints.json` is up to date
 *
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons/styles';
import type { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  isLauncherStyle,
  podFaceGrid,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { launcherRegion } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import {
  IDENTITY_FRAME,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  isGalleryConfiguration,
  SeatRole,
  type IChassisHardpointTable,
  type IEmptyCoverSpec,
  type IHardpoint,
  type IPodFace,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionTreeForConfiguration,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { readBodyRecipes } from './bodies';
import {
  CarrierKind,
  MountFacing,
  PrimitiveKind,
  type IMountRecipe,
  type ISeat,
} from './contract';
import {
  checkPointsSurface,
  mergePoints,
  movedSeats,
  POINTS_DIR,
  readPointsFile,
} from './points';
import { reviewedWeaponLayouts } from './weaponFrames';

export const SEAT_SECTIONS_FILE = join(__dirname, 'seatSections.json');
export const BODY_CUTS_FILE = join(__dirname, 'bodyCuts.json');
export const PREPARED_HARDPOINTS_FILE = join(
  __dirname,
  '../../../src/components/gameplay/miniatureHierarchy/data/preparedHardpoints.json',
);

export type SeatSectionMap = Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

export interface ICustomSeatDef {
  readonly id: string;
  readonly section: string;
  readonly location: string;
  readonly facing: HardpointFacing;
  readonly group: MechPartGroup;
  readonly rest: IFrame;
}

export interface IBodyCutConfig {
  readonly seatRoles?: Readonly<Record<string, SeatRole>>;
  readonly collarFronts?: Readonly<Record<string, number>>;
  /** Body units from a seat to the muzzle of the artist's print, where no
   * barrel was cut out to measure it.
   *
   * The Panther's 21.452 comes from the printed PPC in the released model
   * panther-alley-cat-1: one connected shell, 21.4485 long at studio level
   * and 21.4483 at board level (16.83 map units over the 35 t map scale).
   * It is the length of that shell. The shell starts 5.07 ahead of the
   * measured seat origin (6.37 ahead of the moved one), so a gun drawn from the
   * seat ends that far short of the print's muzzle. `__tests__/pantherMuzzle.test.ts` measures the shell. */
  readonly muzzles?: Readonly<Record<string, number>>;
  /** Usable height measured on the bare housing for one replacement rack. */
  readonly podHeights?: readonly {
    readonly seats: readonly string[];
    readonly style: ModuleStyle;
    readonly height: number;
  }[];
  /** Moves a single-weapon bracket along the seat's local Z where the fitted
   * rack needs more room than the recipe's pose gives. The distance was
   * measured against this socket, so a revised one needs a new measurement. */
  readonly slotClearances?: readonly {
    readonly seat: string;
    readonly style: ModuleStyle;
    readonly z: number;
  }[];
  readonly emptyCovers?: Readonly<Record<string, IEmptyCoverSpec>>;
  readonly customSeats?: readonly ICustomSeatDef[];
  /** Shell removals always run before clips, whatever the order here. A
   * section's clips then apply in order, each to what the ones before it left.
   * A side torso of the Catapult C1 starts with its rear low box. The other
   * three may then follow in any order. Without that start, some orders leave
   * the hull open once the walls move to |x| 5, as a rebuilt model could need:
   * on the left the upper wall box and then the rear low box, on the right the
   * sloped box ahead of both. A shell removal may find nothing on the bare
   * body: the Wasp's take the chest guns that a mount adds. */
  readonly sectionCuts: readonly ISectionCut[];
}

export type BodyCutsMap = Readonly<Record<string, IBodyCutConfig>>;

const VALID_SECTIONS: ReadonlySet<string> = new Set(Object.values(SectionId));

export type ReleasedSurfaces = Readonly<
  Record<
    string,
    {
      readonly prepared: Readonly<Record<string, string>>;
      readonly surface: Readonly<Record<string, string>>;
    }
  >
>;

export function readReleasedSurfaces(
  file = join(__dirname, 'releasedSurfaces.json'),
): ReleasedSurfaces {
  return JSON.parse(readFileSync(file, 'utf8')) as ReleasedSurfaces;
}

export function readSeatSections(file = SEAT_SECTIONS_FILE): SeatSectionMap {
  return JSON.parse(readFileSync(file, 'utf8')) as SeatSectionMap;
}

export function readBodyCuts(file = BODY_CUTS_FILE): BodyCutsMap {
  return JSON.parse(readFileSync(file, 'utf8')) as BodyCutsMap;
}

function hasActuator(
  slots: readonly (string | null)[] | undefined,
  actuator: string,
): boolean {
  return Boolean(slots?.some((slot) => slot === actuator));
}

interface IGalleryUnit extends IFullUnit {
  readonly configuration: Exclude<MechConfiguration, MechConfiguration.LAM>;
}

function isGalleryUnit(unit: IFullUnit): unit is IGalleryUnit {
  return isMechUnit(unit) && isGalleryConfiguration(unit.configuration);
}

/** Resolve only the exact BattleMech record used by the gallery. */
export function checkedGalleryUnit(
  referenceId: string,
  configuration?: MechConfiguration,
): IGalleryUnit {
  const service = getNodeCanonicalUnitService();
  const unit = service.getByIdSync(referenceId, {
    family: 'battlemechs',
    strict: true,
  });
  if (!unit || unit.id !== referenceId || !isGalleryUnit(unit))
    throw Error('Missing or unsupported BattleMech reference ' + referenceId);
  if (configuration !== undefined && unit.configuration !== configuration)
    throw Error(
      'Expected ' +
        configuration +
        ' configuration for ' +
        referenceId +
        ', found ' +
        String(unit.configuration),
    );
  return unit;
}

/** Physically present sections in canonical order, derived from configuration
 * and the reference unit's arm actuators. */
export function physicalSectionsForBody(
  referenceId: string,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): SectionId[] {
  const unit = checkedGalleryUnit(referenceId, configuration);
  const absent = new Set<SectionId>();
  if (unit.criticalSlots) {
    const slots = unit.criticalSlots as Readonly<
      Record<string, readonly (string | null)[] | undefined>
    >;
    if (!hasActuator(slots.LEFT_ARM, 'Lower Arm Actuator'))
      absent.add(SectionId.LEFT_FOREARM);
    if (!hasActuator(slots.LEFT_ARM, 'Hand Actuator'))
      absent.add(SectionId.LEFT_HAND);
    if (!hasActuator(slots.RIGHT_ARM, 'Lower Arm Actuator'))
      absent.add(SectionId.RIGHT_FOREARM);
    if (!hasActuator(slots.RIGHT_ARM, 'Hand Actuator'))
      absent.add(SectionId.RIGHT_HAND);
  }
  return sectionTreeForConfiguration(configuration)
    .map((node) => node.id)
    .filter((id) => !absent.has(id));
}

function mapFacing(facing: MountFacing): HardpointFacing {
  return facing === MountFacing.Rear
    ? HardpointFacing.REAR
    : HardpointFacing.FRONT;
}

/** Only a housing mounted directly on this seat defines its opening. A
 * sub-rack on a bracket has its own frame. Prefer the largest reviewed
 * plate as a whole, so width and height always come from the same fit. */
function podFaceForSeat(
  recipe: IMountRecipe,
  seat: ISeat,
): IPodFace | undefined {
  if (seat.profile.id !== 'pod-face') return;
  let face: IPodFace | undefined;
  for (const carrier of recipe.carriers) {
    if (
      carrier.kind !== CarrierKind.Housing ||
      !seat.allowed.includes(carrier.id)
    )
      continue;
    const plate = carrier.primitives.find((p) => p.kind === PrimitiveKind.Face);
    if (
      plate &&
      (!face || plate.width * plate.height > face.width * face.height)
    ) {
      const { width, height, front } = plate;
      face = { width, height, front };
    }
  }
  if (!face)
    throw Error(`Missing launcher face for ${recipe.body.id} seat ${seat.id}`);
  return face;
}

/** Some original prints keep a moulded launcher behind the replacement
 * face. The reviewed blank gives the plate that hides it when unequipped. */
function podCover(
  recipe: IMountRecipe,
  seat: ISeat,
): IEmptyCoverSpec | undefined {
  const blank = recipe.carriers.find(
    (c) => c.kind === CarrierKind.Cover && seat.allowed.includes(c.id),
  );
  const plate = blank?.primitives.find((p) => p.kind === PrimitiveKind.Block);
  if (!plate) return;
  const [width, depth, height] = plate.size;
  return { width, height, depth, material: plate.material };
}

/** Build validated `IChassisHardpointTable` records for every prepared body
 * recipe. Throws with body and seat names if any seat lacks a valid section,
 * or if an approved body lacks calibrated `sectionCuts` in `bodyCuts.json`. */
export function buildPreparedHardpointTables(
  recipes: readonly IMountRecipe[],
  seatSections: SeatSectionMap,
  bodyCuts: BodyCutsMap = readBodyCuts(),
  pointsDirectory = POINTS_DIR,
  releasedSurfaces = readReleasedSurfaces(),
): IChassisHardpointTable[] {
  const recipeById = new Map(recipes.map((r) => [r.body.id, r]));
  for (const bodyId of Object.keys(seatSections)) {
    const recipe = recipeById.get(bodyId);
    if (!recipe)
      throw Error(
        `seatSections.json names unknown body "${bodyId}" (no matching recipe)`,
      );
    const knownSeats = new Set(recipe.seats.map((s) => s.id));
    for (const seatId of Object.keys(seatSections[bodyId])) {
      if (!knownSeats.has(seatId))
        throw Error(
          `seatSections.json names unknown seat "${seatId}" on body "${bodyId}"`,
        );
    }
  }
  for (const bodyId of Object.keys(bodyCuts)) {
    const recipe = recipeById.get(bodyId);
    if (!recipe)
      throw Error(
        `bodyCuts.json names unknown body "${bodyId}" (no matching recipe)`,
      );
    const knownSeats = new Set(recipe.seats.map((s) => s.id));
    const cfg = bodyCuts[bodyId];
    for (const seatId of Object.keys(cfg.collarFronts ?? {})) {
      if (
        !knownSeats.has(seatId) &&
        !cfg.customSeats?.some((s) => s.id === seatId)
      )
        throw Error(
          `bodyCuts.json collarFronts names unknown seat "${seatId}" on body "${bodyId}"`,
        );
    }
    for (const seatId of Object.keys(cfg.muzzles ?? {})) {
      if (!knownSeats.has(seatId))
        throw Error(
          `bodyCuts.json muzzles names unknown seat "${seatId}" on body "${bodyId}"`,
        );
    }
    for (const seatId of Object.keys(cfg.seatRoles ?? {})) {
      if (!knownSeats.has(seatId))
        throw Error(
          `bodyCuts.json seatRoles names unknown seat "${seatId}" on body "${bodyId}"`,
        );
    }
    for (const seatId of Object.keys(cfg.emptyCovers ?? {})) {
      if (!knownSeats.has(seatId))
        throw Error(
          `bodyCuts.json emptyCovers names unknown seat "${seatId}" on body "${bodyId}"`,
        );
    }
  }

  const tables: IChassisHardpointTable[] = [];
  for (const recipe of recipes) {
    const bodyId = recipe.body.id;
    const sectionMap = seatSections[bodyId];
    if (!sectionMap)
      throw Error(
        `Missing seatSections.json entry for body "${bodyId}" (first seat: "${recipe.seats[0]?.id ?? 'none'}")`,
      );
    const cutConfig = bodyCuts[bodyId];
    if (recipe.approvals.length > 0 && !cutConfig?.sectionCuts.length)
      throw Error(
        `Missing calibrated sectionCuts in bodyCuts.json for approved body "${bodyId}"`,
      );

    const sections = physicalSectionsForBody(recipe.body.referenceId);
    const presentSections = new Set(sections);

    if (cutConfig) {
      for (const cut of cutConfig.sectionCuts) {
        if (!presentSections.has(cut.section))
          throw Error(
            `bodyCuts.json cut section "${cut.section}" on body "${bodyId}" is not in its physical sections`,
          );
      }
    }

    const hardpoints: IHardpoint[] = recipe.seats.map((seat) => {
      const rawSection = sectionMap[seat.id];
      if (!rawSection)
        throw Error(
          `Missing section mapping for body "${bodyId}" seat "${seat.id}" in seatSections.json`,
        );
      if (!VALID_SECTIONS.has(rawSection))
        throw Error(
          `Invalid section "${rawSection}" for body "${bodyId}" seat "${seat.id}"`,
        );
      const location = mapMechLocation(seat.location);
      if (!location)
        throw Error(
          `Unknown location "${seat.location}" for body "${bodyId}" seat "${seat.id}"`,
        );
      const role = cutConfig?.seatRoles?.[seat.id];
      const podFace = podFaceForSeat(recipe, seat);
      const saddle = recipe.carriers
        .filter((c) => seat.fixtures.includes(c.id))
        .flatMap((c) => c.primitives)
        .find((p) => p.kind === PrimitiveKind.Block && p.name === 'saddle');
      const weaponLayouts =
        (role ?? SeatRole.PRIMARY) === SeatRole.PRIMARY
          ? reviewedWeaponLayouts(
              recipe,
              seat,
              sectionMap,
              cutConfig?.seatRoles ?? {},
            )
          : undefined;
      const emptyCover =
        cutConfig?.emptyCovers?.[seat.id] ??
        (podFace ? podCover(recipe, seat) : undefined);
      return {
        id: seat.id,
        section: rawSection as SectionId,
        location,
        facing: mapFacing(seat.facing),
        group: seat.parent,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: seat.id,
          rest: seat.rest,
        },
        allowed: [...seat.allowed],
        ...(role ? { role } : {}),
        ...(emptyCover ? { emptyCover } : {}),
        ...(podFace ? { podFace } : {}),
        ...(saddle?.kind === PrimitiveKind.Block && role !== SeatRole.ALTERNATE
          ? { saddle: { center: saddle.center, size: saddle.size } }
          : {}),
        ...(weaponLayouts ? { weaponLayouts } : {}),
      };
    });

    // A taller single rack may use spare armor above and below the stock
    // plate. Preserve its width, depth and aim, and leave shared pods alone.
    for (const { seats, style, height } of cutConfig?.podHeights ?? []) {
      if (!Array.isArray(seats) || !seats.length || !isLauncherStyle(style))
        throw Error(`Invalid bodyCuts.json podHeights for "${bodyId}"`);
      for (const id of seats) {
        const index = hardpoints.findIndex((h) => h.id === id);
        const seat = hardpoints[index];
        if (!seat?.podFace)
          throw Error(
            `bodyCuts.json podHeights requires a pod at "${id}" on body "${bodyId}"`,
          );
        const { width, front } = seat.podFace;
        const { columns } = podFaceGrid(
          style,
          launcherRegion(seat.location),
          width,
          height,
        );
        const plate = { width, height, front, columns };
        hardpoints[index] = {
          ...seat,
          weaponLayouts: [
            ...(seat.weaponLayouts ?? []),
            { slots: [{ style, frame: IDENTITY_FRAME, plate }] },
          ],
        };
      }
    }

    for (const { seat: id, style, z } of cutConfig?.slotClearances ?? []) {
      if (!Number.isFinite(z))
        throw Error(`Invalid bodyCuts.json slotClearances for "${bodyId}"`);
      const index = hardpoints.findIndex((h) => h.id === id);
      const layouts = hardpoints[index]?.weaponLayouts ?? [];
      const rack = layouts.findIndex(
        ({ slots }) => slots.length === 1 && slots[0].style === style,
      );
      if (rack < 0)
        throw Error(
          `bodyCuts.json slotClearances requires a "${style}" slot at "${id}" on body "${bodyId}"`,
        );
      const [slot] = layouts[rack].slots;
      const [x, y, depth] = slot.frame.origin;
      const frame: IFrame = { ...slot.frame, origin: [x, y, depth + z] };
      hardpoints[index] = {
        ...hardpoints[index],
        weaponLayouts: layouts.map((layout, i) =>
          i === rack ? { ...layout, slots: [{ ...slot, frame }] } : layout,
        ),
      };
    }

    for (const custom of cutConfig?.customSeats ?? []) {
      if (!VALID_SECTIONS.has(custom.section))
        throw Error(
          `Invalid section "${custom.section}" for custom seat "${custom.id}" on body "${bodyId}"`,
        );
      const location = mapMechLocation(custom.location);
      if (!location)
        throw Error(
          `Unknown location "${custom.location}" for custom seat "${custom.id}" on body "${bodyId}"`,
        );
      hardpoints.push({
        id: custom.id,
        section: custom.section as SectionId,
        location,
        facing: custom.facing,
        group: custom.group,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: custom.id,
          rest: custom.rest,
        },
        role: SeatRole.PRIMARY,
        customOnly: true,
      });
    }

    const table: IChassisHardpointTable = {
      version: 1,
      chassisId: bodyId,
      source: ChassisSource.PREPARED_BODY,
      configuration: MechConfiguration.BIPED,
      sections,
      joints: [],
      hardpoints: hardpoints.map((seat) => {
        const collarFront = cutConfig?.collarFronts?.[seat.id];
        const muzzle = cutConfig?.muzzles?.[seat.id];
        return {
          ...seat,
          ...(collarFront === undefined ? {} : { collarFront }),
          ...(muzzle === undefined ? {} : { muzzle }),
        };
      }),
      ...(cutConfig?.sectionCuts.length
        ? { sectionCuts: cutConfig.sectionCuts }
        : {}),
    };
    const file = readPointsFile(bodyId, pointsDirectory);
    let merged = table;
    if (file) {
      // The bare surfaces are not in the repository. Their digests are
      // recorded per prepared body in `releasedSurfaces.json`.
      const known = releasedSurfaces[bodyId];
      if (!known || !isDeepStrictEqual(known.prepared, recipe.body.prepared))
        throw Error(
          `Stale points file for ${bodyId}: releasedSurfaces.json does not name this body`,
        );
      checkPointsSurface(file, bodyId, known.surface);
      merged = mergePoints(table, file);
    }
    const errors = hardpointTableErrors(merged);
    if (errors.length)
      throw Error(
        `Generated hardpoint table for "${bodyId}" is invalid:\n` +
          errors.join('\n'),
      );
    tables.push(merged);
  }
  return tables;
}

export function serializeHardpointTables(
  tables: readonly IChassisHardpointTable[],
): string {
  return JSON.stringify(tables, null, 2) + '\n';
}

export function checkPreparedHardpoints(
  outputFile = PREPARED_HARDPOINTS_FILE,
  recipes: readonly IMountRecipe[] = readBodyRecipes(),
  seatSections: SeatSectionMap = readSeatSections(),
  bodyCuts: BodyCutsMap = readBodyCuts(),
): {
  readonly tables: readonly IChassisHardpointTable[];
  readonly expected: string;
  readonly upToDate: boolean;
} {
  const tables = buildPreparedHardpointTables(recipes, seatSections, bodyCuts);
  const expected = serializeHardpointTables(tables);
  const actual = existsSync(outputFile)
    ? readFileSync(outputFile, 'utf8')
    : undefined;
  return { tables, expected, upToDate: actual === expected };
}

function main() {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean', default: false },
    },
  });
  const result = checkPreparedHardpoints();
  for (const moved of result.tables.flatMap(movedSeats))
    process.stdout.write(moved + '\n');
  if (values.check) {
    if (!result.upToDate)
      throw Error(
        `Prepared hardpoint tables are out of date at ${PREPARED_HARDPOINTS_FILE}. Run \`npm run miniatures:hardpoints\`.`,
      );
    process.stdout.write(
      `Verified ${result.tables.length} prepared hardpoint tables in ${PREPARED_HARDPOINTS_FILE}.\n`,
    );
    return;
  }
  mkdirSync(dirname(PREPARED_HARDPOINTS_FILE), { recursive: true });
  writeFileSync(PREPARED_HARDPOINTS_FILE, result.expected, 'utf8');
  process.stdout.write(
    `Wrote ${result.tables.length} prepared hardpoint tables to ${PREPARED_HARDPOINTS_FILE}.\n`,
  );
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      String(error instanceof Error ? error.stack : error) + '\n',
    );
    process.exitCode = 1;
  }
}
