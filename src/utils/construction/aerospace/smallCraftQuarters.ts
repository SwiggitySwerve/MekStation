/**
 * Pure Small Craft crew/quarters threshold and zero-quarters proof rules.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `TestSmallCraft.java:69` (`MINIMUM_CREW_AND_QUARTERS_THRESHOLD_TONS = 25.0`)
 * - `TestSmallCraft.java:340-342` (`requiresMinimumCrewAndQuarters`)
 * - `TestSmallCraft.java:775-778` (`correctCrew` exemption at `<= 25 t`)
 * - `TestAero.java:1166-1174` (`getWeightQuarters` sums only `bay.isQuarters()`)
 * - `TestSmallCraft.java:852` (`calculateWeightExact` includes `getWeightQuarters()`)
 *
 * Pinned MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 * - `AeroUtil.java:314-345,361-366` (`removeQuarters` for `<= 25 t` Small Craft)
 * - `LACrewView.java:240-241`
 */

/**
 * Maximum Small Craft tonnage exempt from standard crew/quarters requirements
 * (`TestSmallCraft.java:69`).
 */
export const SMALL_CRAFT_MINIMUM_CREW_AND_QUARTERS_THRESHOLD_TONS = 25;

/**
 * True when a Small Craft exceeds the emergency-scale threshold and requires
 * standard crew and quarters allocation (`TestSmallCraft.java:340-342`).
 */
export function smallCraftRequiresMinimumCrewAndQuarters(
  tonnage: number,
): boolean {
  return (
    Number.isFinite(tonnage) &&
    tonnage > SMALL_CRAFT_MINIMUM_CREW_AND_QUARTERS_THRESHOLD_TONS
  );
}

/**
 * True when an emergency-scale Small Craft (`0 < tonnage <= 25`) with a present
 * `<transporters>` array and un-diverged crew explicitly proves `0 t` quarters.
 *
 * Standard Small Craft (`tonnage > 25`) require explicit quarters lines because
 * live crew edits strip quarters from `state.transporters` while leaving bay
 * lines intact; absent `transporters` (`undefined`) never reaches this check.
 */
export function isSmallCraftZeroQuartersProven(
  tonnage: number,
  rawQuartersLineCount: number,
  quartersAllowed: boolean,
): boolean {
  return (
    quartersAllowed &&
    rawQuartersLineCount === 0 &&
    Number.isFinite(tonnage) &&
    tonnage > 0 &&
    !smallCraftRequiresMinimumCrewAndQuarters(tonnage)
  );
}
