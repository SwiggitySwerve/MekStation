/**
 * Prepared hardpoint generator checks: `checkPreparedHardpoints` agrees with
 * the committed JSON, missing seat sections fail naming body and seat, and
 * unknown seats or sections are refused.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { readBodyRecipes } from '../mounts/bodies';
import {
  buildPreparedHardpointTables,
  checkPreparedHardpoints,
  readSeatSections,
} from '../mounts/hardpoints';

describe('prepared hardpoint generator', () => {
  it('committed preparedHardpoints.json is up to date with recipes and seatSections.json', () => {
    const result = checkPreparedHardpoints();
    expect(result.upToDate).toBe(true);
    expect(result.tables).toHaveLength(5);
  });

  it('fails and names the body and seat when a seat lacks a section mapping', () => {
    const recipes = readBodyRecipes();
    const sections = JSON.parse(JSON.stringify(readSeatSections())) as Record<
      string,
      Record<string, string>
    >;
    delete sections['wasp-wsp-1l']['right-elbow'];
    expect(() => buildPreparedHardpointTables(recipes, sections)).toThrow(
      /wasp-wsp-1l.*right-elbow/,
    );
  });

  it('fails when seatSections.json names an unknown seat or invalid section', () => {
    const recipes = readBodyRecipes();
    const unknownSeat = JSON.parse(
      JSON.stringify(readSeatSections()),
    ) as Record<string, Record<string, string>>;
    unknownSeat['wasp-wsp-1l']['phantom-seat'] = 'left-torso';
    expect(() => buildPreparedHardpointTables(recipes, unknownSeat)).toThrow(
      /phantom-seat.*wasp-wsp-1l|wasp-wsp-1l.*phantom-seat/,
    );

    const badSection = JSON.parse(JSON.stringify(readSeatSections())) as Record<
      string,
      Record<string, string>
    >;
    badSection['wasp-wsp-1l']['right-elbow'] = 'not-a-section';
    expect(() => buildPreparedHardpointTables(recipes, badSection)).toThrow(
      /not-a-section.*wasp-wsp-1l.*right-elbow|wasp-wsp-1l.*right-elbow/,
    );
  });
});
