import {
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { bounds, section, top } from '../geometry.test-helpers';
import { riflemanStudy } from '../rifleman';
import { warhammerStudy } from '../warhammer';

function finder(parts: readonly IMechPart[]) {
  return (id: string) => {
    const part = parts.find((p) => p.id === id);
    if (!part) throw new Error('missing ' + id);
    return bounds(part);
  };
}

const volume = ({ size }: IMechPart) => size[0] * size[1] * size[2];

const rifleman = riflemanStudy(false);
const warhammer = warhammerStudy(false);
const rfl = finder(rifleman);
const whm = finder(warhammer);

describe('rifleman and warhammer heavy frames', () => {
  it('crowns the slim frame with one central rear panel and the wide one with twin stubs', () => {
    const [panel, ...rest] = section(rifleman, 0, top(rifleman) - 1);
    expect(rest).toEqual([]);
    expect(panel).toEqual([-4, 4]);
    expect(rfl('array').high[1]).toBeLessThanOrEqual(rfl('torso').low[1]);

    const stubs = section(warhammer, 0, top(warhammer) - 1);
    expect(stubs).toHaveLength(2);
    expect(stubs[0]![1]).toBeLessThan(-8);
    expect(stubs[1]![0]).toBeGreaterThan(8);
    expect(top(rifleman) - top(warhammer)).toBeGreaterThanOrEqual(5);
  });

  it('sets the rifleman cab on the roof and thrusts the warhammer head out under its brow', () => {
    expect(rfl('head').low[2]).toBe(rfl('torso').high[2]);
    expect(whm('head').low[1]).toBe(whm('torso').high[1]);
    expect(whm('head').high[2]).toBeLessThanOrEqual(whm('torso').high[2]);
    for (const side of ['l', 'r']) {
      const lens = whm('optic-' + side);
      expect(lens.part.material).toBe(MechPartMaterial.Eye);
      expect(lens.low[1]).toBeGreaterThan(whm('torso').high[1]);
    }
  });

  it('pairs long, high sleeves against short, low, square shrouds', () => {
    for (const side of ['l', 'r']) {
      const sleeve = rfl('forearm-' + side).part.size;
      const shroud = whm('forearm-' + side).part.size;
      expect(sleeve[1] / sleeve[2]).toBeGreaterThanOrEqual(3);
      expect(shroud[1] / shroud[2]).toBeLessThanOrEqual(2);
      expect(rfl('forearm-' + side).low[2]).toBeGreaterThan(
        rfl('hip-' + side).low[2],
      );
      expect(whm('forearm-' + side).low[2]).toBeLessThan(
        whm('hip-' + side).low[2],
      );
      // The physical front plate is the arm's furthest-forward bare surface.
      expect(rfl('housing-' + side).low[1]).toBe(
        rfl('forearm-' + side).high[1],
      );
      expect(whm('housing-' + side).low[1]).toBe(
        whm('forearm-' + side).high[1],
      );
    }
    // Daylight between each arm and the body at the arm's own height.
    expect(section(rifleman, 0, 25)).toHaveLength(3);
    expect(section(warhammer, 0, 18)).toHaveLength(4);
  });

  it('gives the warhammer shoulders over four times the mass and rising above its head', () => {
    const rflShoulder = volume(rfl('shoulder-r').part);
    expect(volume(whm('shoulder-r').part)).toBeGreaterThan(4 * rflShoulder);
    expect(whm('pauldron-r').high[2]).toBeGreaterThan(whm('brow').high[2]);
    expect(rfl('shoulder-cap-r').high[2]).toBeLessThan(rfl('head').high[2]);
  });

  it('walks the rifleman on a narrow stride and braces the warhammer wide', () => {
    const footWidth = (find: typeof rfl) => find('foot-r').high[0];
    const stride = (find: typeof rfl) =>
      find('foot-l').low[1] - find('foot-r').low[1];
    expect(footWidth(rfl)).toBeLessThanOrEqual(10);
    expect(footWidth(whm)).toBeGreaterThanOrEqual(15);
    expect(stride(rfl)).toBe(4);
    expect(stride(whm)).toBe(2);
  });

  it.each([
    ['rifleman', riflemanStudy],
    ['warhammer', warhammerStudy],
  ] as const)('keeps the %s weapon preview removable', (_, study) => {
    const bare = study(false);
    const preview = study(true);
    const ids = new Set(bare.map((p) => p.id));
    const added = preview.filter((p) => !ids.has(p.id));
    expect(added.length).toBeGreaterThan(0);
    expect(preview.filter((p) => ids.has(p.id))).toEqual(bare);
    const front = Math.max(...bare.map((p) => bounds(p).high[1]));
    expect(added.some((p) => bounds(p).high[1] > front)).toBe(true);
    expect(bare.some((p) => p.id.startsWith('bore'))).toBe(false);
  });
});
