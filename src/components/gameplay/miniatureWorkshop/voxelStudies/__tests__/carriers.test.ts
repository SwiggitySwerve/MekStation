/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import type { IMechPart } from '../../../tabletop/mechKitParts';

import { archerStudy } from '../archer';
import { catapultStudy } from '../catapult';
import { bounds, section, top, getBox as get } from '../geometry.test-helpers';

// True when some other part sits on the +Y face of the host inside its outline.
function frontCovered(parts: readonly IMechPart[], id: string) {
  const host = get(parts, id);
  return parts
    .map(bounds)
    .some(
      (b) =>
        b.part.id !== id &&
        b.low[1] === host.high[1] &&
        b.low[0]! < host.high[0]! &&
        b.high[0]! > host.low[0]! &&
        b.low[2]! < host.high[2]! &&
        b.high[2]! > host.low[2]!,
    );
}

const removable = (id: string) => /^(array|port|jet-|nozzle-)/.test(id);

describe('Catapult voxel study', () => {
  const fitted = catapultStudy();
  const bare = catapultStudy(false);

  it('folds each hock behind the heel and thrusts a beaked cockpit forward', () => {
    const [[hockBack, hockFront]] = section(bare, 1, 12);
    const [[heelBack, toeFront]] = section(bare, 1, 0);
    expect(hockFront).toBeLessThan(0);
    expect(hockBack).toBeLessThan(heelBack! - 5);
    expect(toeFront).toBeGreaterThan(10);
    // The beak is the forward-most point of the hull, well ahead of the chest.
    const [[, beakTip]] = section(bare, 1, 33);
    expect(beakTip).toBe(19);
    expect(beakTip! - get(bare, 'torso').high[1]!).toBeGreaterThanOrEqual(10);
    expect(get(bare, 'eye').high[1]).toBeGreaterThan(
      get(bare, 'torso').high[1]!,
    );
  });

  it('hangs armless pods clear of the keel and raises removable arrays over them', () => {
    expect(section(bare, 0, 28)).toHaveLength(3);
    expect(bare.some((p) => removable(p.id))).toBe(false);
    expect(top(bare)).toBe(40);
    expect(section(bare, 0, 42)).toEqual([]);
    // With fittings, two separate towers stand above the cockpit hood.
    const towers = section(fitted, 0, 42);
    expect(towers).toHaveLength(2);
    expect(
      towers.every(([lo, hi]) => Math.min(Math.abs(lo!), Math.abs(hi!)) >= 14),
    ).toBe(true);
    expect(top(fitted) - top(bare)).toBe(6);
    for (const side of ['l', 'r'])
      expect(frontCovered(fitted, 'housing-' + side)).toBe(false);
    expect(fitted.filter((p) => !removable(p.id))).toEqual(bare);
  });
});

describe('Archer voxel study', () => {
  const fitted = archerStudy();
  const bare = archerStudy(false);

  it('stands on straight legs with daylight between the forearms and the abdomen', () => {
    for (const side of ['l', 'r']) {
      const knee = get(bare, 'joint-' + side);
      const foot = get(bare, 'foot-' + side);
      const middle = (b: ReturnType<typeof bounds>) =>
        (b.low[1]! + b.high[1]!) / 2;
      expect(Math.abs(middle(knee) - middle(foot))).toBeLessThanOrEqual(1);
      expect(frontCovered(bare, 'forearm-' + side)).toBe(false);
      expect(get(bare, 'forearm-' + side).high[1]).toBeGreaterThan(
        get(bare, 'torso').high[1]!,
      );
    }
    // A reverse-leg marker would flip the knee detail backwards.
    expect(bare.some((p) => p.id.startsWith('heel-'))).toBe(false);
    expect(section(bare, 0, 28)).toHaveLength(3);
  });

  it('sinks the hooded cockpit between flat saddles that the tall arrays overtop', () => {
    const head = get(bare, 'head');
    expect(head.low[2]).toBe(get(bare, 'torso').high[2]);
    expect(get(bare, 'brim').high[1]).toBeGreaterThan(
      get(bare, 'torso').high[1]! + 3,
    );
    // Bare: the cowl is the summit and nothing rests on either saddle rim.
    expect(top(bare)).toBe(51);
    expect(bare.some((p) => removable(p.id))).toBe(false);
    for (const side of ['l', 'r']) {
      const rim = get(bare, 'saddle-rim-' + side);
      expect(rim.high[2]).toBe(45);
      expect(
        section(bare, 0, 46).some(
          ([lo, hi]) => lo! < rim.high[0]! && hi! > rim.low[0]!,
        ),
      ).toBe(false);
    }
    // Fitted: a tower on each saddle, with the hood visible between them.
    expect(section(fitted, 0, 49)).toHaveLength(3);
    expect(top(fitted) - top(bare)).toBe(3);
    expect(fitted.filter((p) => !removable(p.id))).toEqual(bare);
  });
});

it('gives the pair different stances, heights and cockpit placements', () => {
  const catapult = catapultStudy(false);
  const archer = archerStudy(false);
  expect(top(archer) - top(catapult)).toBeGreaterThanOrEqual(10);
  // One cockpit projects ahead of the hull; the other sits on the shoulders.
  expect(get(catapult, 'head').high[2]).toBeLessThan(
    get(catapult, 'torso').high[2]! + 2,
  );
  expect(get(archer, 'head').low[2]).toBe(get(archer, 'torso').high[2]);
  expect(get(catapult, 'eye').high[1]).toBeGreaterThan(
    get(archer, 'eye').high[1]! + 4,
  );
});
