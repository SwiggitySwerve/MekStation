/**
 * Shared Dynamic Pip Engine
 *
 * Computes armor and structure pip positions from a template's `<rect>`
 * region geometry, generalizing the dynamic layout logic in `armor.ts`
 * so every unit family (mech / vehicle / aerospace / protomech) lays
 * out pips through one engine.
 *
 * The engine builds on `ArmorPipLayout` — the proven MegaMekLab-derived
 * region-geometry layout (mirroring `ArmorPipLayout.java` +
 * `PrintEntity.java`) — and adds two cross-family concerns:
 *
 *   - the `grouped`-layout element-lookup fallback: when a region's
 *     primary element ID is absent, retry `getElementById(id +
 *     "grouped")` (MegaMekLab `PrintEntity.java`);
 *   - the alternate-clustering flag (`groupByFive` in `ArmorPipLayout`,
 *     `ArmorPipLayout.java`'s grouped-by-five placement) surfaced so
 *     callers can request clustered pip placement.
 *
 * Region rect geometry is read from the `<rect>` `x/y/width/height`
 * attributes (`Bounds.fromRect`). When a caller instead measures via
 * `getBBox()`, the template SVG MUST be mounted in a live DOM first —
 * see `TemplateRecordSheetRenderer.mount()`.
 *
 * @spec openspec/changes/add-templated-vehicle-aero-proto-record-sheets/specs/record-sheet-export/spec.md
 *   (Requirement: Shared Dynamic Pip Engine)
 */

import { ArmorPipLayout, Bounds } from '../ArmorPipLayout';
import { createPipMark, DEFAULT_PIP_STROKE, FILL_WHITE } from '../pipMark';
import {
  BATTLEARMOR_TEMPLATE_IDS,
  INFANTRY_MAX_TROOPERS,
  INFANTRY_TEMPLATE_IDS,
} from './templateElementIds';

/**
 * Options controlling a single pip-layout operation.
 */
export interface PipLayoutOptions {
  /** Apply the biped artwork constraints to locally drawn regions. */
  readonly fitBiped?: boolean;
  /** Pip fill colour. Defaults to white. */
  readonly fill?: string;
  /** Pip stroke width. Defaults to 0.5. */
  readonly strokeWidth?: number;
  /** CSS class applied to each rendered pip element. */
  readonly className?: string;
  /** Stagger alternating rows (used by some location diagrams). */
  readonly staggered?: boolean;
  /**
   * Request the alternate clustered ("grouped-by-five") placement from
   * MegaMekLab `ArmorPipLayout.java`. Default `false` matches the mech
   * path's standard layout.
   */
  readonly clustered?: boolean;
}

/**
 * Resolve a pip-group element by ID, applying the `grouped`-layout
 * fallback when the primary ID is absent.
 *
 * Mirrors MegaMekLab `PrintEntity.java`: armor diagrams may expose
 * either a primary pip region (`armorPipsLS`) or, when the canonical
 * sheet packs that location into a grouped cluster, only the
 * `<id>grouped` twin (`armorPipsLSgrouped`).
 *
 * @returns the resolved element, or `null` when neither ID exists.
 */
export function resolvePipGroup(
  svgDoc: Document,
  groupId: string,
): Element | null {
  const primary = svgDoc.getElementById(groupId);
  if (primary) {
    return primary;
  }
  // Grouped-layout fallback — retry the `<id>grouped` element.
  return svgDoc.getElementById(`${groupId}grouped`);
}

/**
 * Lay out `count` pip elements inside a template region group.
 *
 * Resolves the group (with the `grouped` fallback), then delegates to
 * `ArmorPipLayout.addPips`, which positions exactly `count` pips within
 * the region's measured `<rect>` bounds. A `count` of zero or fewer is
 * a no-op. An unresolvable group ID is a no-op (logged by the caller's
 * own diagnostics, not here — the engine stays pure).
 *
 * @returns `true` when the group resolved and layout ran, `false` when
 *   the group could not be resolved.
 */
export function layoutPips(
  svgDoc: Document,
  groupId: string,
  count: number,
  options: PipLayoutOptions = {},
): boolean {
  if (count <= 0) {
    return false;
  }
  const group = resolvePipGroup(svgDoc, groupId);
  if (!group) {
    return false;
  }
  layoutPipsInGroup(svgDoc, group, count, options);
  return true;
}

/**
 * Lay out pips against an already-resolved group element.
 *
 * Used when the caller has resolved the group itself (e.g.
 * `TemplateRecordSheetRenderer.applyPips`). Skips the
 * `resolvePipGroup` step; the `grouped` fallback is the caller's
 * responsibility in that path.
 */
export function layoutPipsInGroup(
  svgDoc: Document,
  group: Element,
  count: number,
  options: PipLayoutOptions = {},
): void {
  if (count <= 0) {
    return;
  }
  ArmorPipLayout.addPips(svgDoc, group, count, {
    fitBiped: options.fitBiped,
    fill: options.fill ?? FILL_WHITE,
    strokeWidth: options.strokeWidth ?? DEFAULT_PIP_STROKE,
    className: options.className,
    staggered: options.staggered ?? false,
    groupByFive: options.clustered ?? false,
  });
}

// ============================================================================
// Wave-2 small-unit pip grids
//
// Two additive helpers for the Wave-2 infantry / battle-armor families.
// They layer ONTO the per-location pip layout above — neither modifies
// `layoutPips` / `layoutPipsInGroup` / `ArmorPipLayout`, so the mech and
// Wave-1 families are unaffected.
// ============================================================================

/** One trooper column's per-suit armor pip count for the BA pip grid. */
export interface BattleArmorTrooperPips {
  /** Zero-based trooper-column index (`0`..`5`). */
  readonly column: number;
  /**
   * Per-suit armor pip count for this trooper — the canonical
   * `armorPips` value. The helper draws `armorPips + 1` pips, mirroring
   * MegaMek `PrintBattleArmor` (`getOArmor(trooper) + 1` — the armor
   * value plus one "trooper" pip).
   */
  readonly armorPips: number;
}

/** The result of one Battle Armor per-trooper pip-grid layout. */
export interface BattleArmorPipGridResult {
  /**
   * Per-column rendered pip counts, indexed by trooper column. Each
   * value is the count of pip `<circle>` elements emitted into that
   * column's `pips_N` region (`armorPips + 1`). Columns with no trooper
   * are absent from the map.
   */
  readonly renderedByColumn: ReadonlyMap<number, number>;
}

/** MegaMekLab 62bf1936, PrintBattleArmor.java:135-174. */
const BA_MAX_ARMOR_DIVISOR = 19;
const BA_PIP_STROKE_WIDTH = 0.9;
const TROOPER_FILL = '#3f3f3f'; // PrintRecordSheet.java:116
/** CSS class applied to each Battle Armor armor pip. */
const BA_PIP_CLASS = 'pip ba-armor';

/**
 * Lay out the Battle Armor per-trooper pip grid.
 *
 * For each trooper present in `troopers`, resolves the matching
 * `pips_<column>` `<rect>` region
 * (`BATTLEARMOR_TEMPLATE_IDS.pipsPrefix`) and lays out `armorPips + 1`
 * pip `<circle>` elements as a horizontal row across the region's
 * measured geometry. The `pips_N` element is the region rect itself
 * (not a `<g>` of sub-regions), so the helper measures it directly with
 * `Bounds.fromRect` and spaces the pips by `width / 19` — exactly the
 * placement in MegaMek `PrintBattleArmor` (max BA armor is 18, the
 * `+1` trooper pip makes 19 the divisor).
 *
 * Trooper columns beyond the squad size are left untouched (empty),
 * matching `PrintBattleArmor`, which iterates `0..5` but only fills
 * `i < getTroopers()`.
 *
 * The `+1` "trooper" pip is the documented MegaMek divergence (see the
 * `BATTLEARMOR_TEMPLATE_IDS` catalog comment) — the rendered count per
 * column is therefore `armorPips + 1`, and the Wave-2 fidelity gate
 * asserts exactly that.
 *
 * Additive: this does not touch the per-location layout used by the
 * mech and Wave-1 families.
 *
 * @returns the per-column rendered pip counts (the fidelity-gate input).
 */
export function layoutBattleArmorPipGrid(
  svgDoc: Document,
  troopers: readonly BattleArmorTrooperPips[],
  options: PipLayoutOptions = {},
): BattleArmorPipGridResult {
  const renderedByColumn = new Map<number, number>();
  const fill = options.fill ?? FILL_WHITE;
  const strokeWidth = options.strokeWidth ?? BA_PIP_STROKE_WIDTH;
  const className = options.className ?? BA_PIP_CLASS;

  for (const trooper of troopers) {
    // A real adapter never produces a negative column or armor count;
    // guard defensively so a malformed input is a skip, not a throw.
    if (trooper.column < 0 || trooper.armorPips < 0) {
      continue;
    }
    const groupId = `${BATTLEARMOR_TEMPLATE_IDS.pipsPrefix}${trooper.column}`;
    const region = svgDoc.getElementById(groupId);
    if (!region) {
      continue;
    }
    const bounds = Bounds.fromRect(region);
    if (bounds.width <= 0 || bounds.height <= 0) {
      continue;
    }
    // MegaMek `PrintBattleArmor`: pip count is `getOArmor(trooper) + 1`.
    const pipCount = trooper.armorPips + 1;
    // MegaMekLab truncates the template rectangle and uses the top left
    // of each ring. A draft above 18 armor must still stay inside its row.
    const size =
      Math.trunc(bounds.width) / Math.max(BA_MAX_ARMOR_DIVISOR, pipCount);
    const radius = size * 0.36;
    const cy = Math.trunc(bounds.top) + Math.trunc(bounds.height) / 2;
    for (let p = 0; p < pipCount; p++) {
      const cx = Math.trunc(bounds.left) + size * p + radius;
      const pip = createPipMark(
        svgDoc,
        cx,
        cy,
        radius,
        p === 0 ? TROOPER_FILL : fill,
        strokeWidth,
        className,
      );
      region.parentNode?.appendChild(pip);
    }
    renderedByColumn.set(trooper.column, pipCount);
  }
  return { renderedByColumn };
}

/** The result of one infantry platoon pip-grid layout. */
export interface InfantryPlatoonPipGridResult {
  /**
   * The number of platoon pip markers emitted — one per occupied
   * `soldier_N` slot. Equals the platoon trooper count (clamped to the
   * template's 30-slot capacity). The Wave-2 fidelity gate asserts this
   * equals the fixture's trooper count.
   */
  readonly renderedCount: number;
}

/** CSS class applied to each infantry platoon pip marker. */
const INFANTRY_PLATOON_PIP_CLASS = 'pip platoon-trooper';

/**
 * MegaMekLab 62bf1936, PrintInfantry.java:102-109. Use the paired occupied
 * and empty soldier artwork when present. Legacy unpaired guides use a ring.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
export function layoutInfantryPlatoonPipGrid(
  svgDoc: Document,
  platoonSize: number,
  options: PipLayoutOptions = {},
): InfantryPlatoonPipGridResult {
  const occupied = Math.min(platoonSize, INFANTRY_MAX_TROOPERS);
  const fill = options.fill ?? FILL_WHITE;
  const strokeWidth = options.strokeWidth ?? DEFAULT_PIP_STROKE;
  const className = options.className ?? INFANTRY_PLATOON_PIP_CLASS;

  let renderedCount = 0;
  for (let slot = 1; slot <= INFANTRY_MAX_TROOPERS; slot++) {
    const slotId = `${INFANTRY_TEMPLATE_IDS.soldierPrefix}${slot}`;
    const slotElement = svgDoc.getElementById(slotId);
    if (!slotElement) {
      continue;
    }
    const empty = svgDoc.getElementById(
      `${INFANTRY_TEMPLATE_IDS.noSoldierPrefix}${slot}`,
    );
    const active = slot <= occupied;
    slotElement.setAttribute('visibility', active ? 'visible' : 'hidden');
    svgDoc
      .getElementById(`${INFANTRY_TEMPLATE_IDS.damagePrefix}${slot}`)
      ?.setAttribute('visibility', active ? 'visible' : 'hidden');
    if (empty) {
      empty.setAttribute('visibility', active ? 'hidden' : 'visible');
      if (active) {
        slotElement.classList.add(...className.split(/\s+/).filter(Boolean));
        renderedCount++;
      }
      continue;
    }
    if (!active) continue;
    const bounds = Bounds.fromRect(slotElement);
    if (bounds.width <= 0 || bounds.height <= 0) continue;
    const pip = createPipMark(
      svgDoc,
      bounds.left + bounds.width / 2,
      bounds.centerY,
      Math.min(bounds.width, bounds.height) * 0.18,
      fill,
      strokeWidth,
      className,
    );
    slotElement.parentNode?.appendChild(pip);
    renderedCount++;
  }
  return { renderedCount };
}
