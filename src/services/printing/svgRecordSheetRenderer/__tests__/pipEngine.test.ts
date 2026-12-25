/**
 * Shared Dynamic Pip Engine — unit tests.
 *
 * Covers region-geometry pip layout and the alternate-clustering flag.
 */

import { layoutPipsInGroup } from '../pipEngine';

/**
 * Build a parsed SVG document from markup.
 * The pip engine reads `<rect>` geometry from x/y/width/height
 * attributes, so a parsed (un-mounted) document is sufficient here.
 */
function parseSvg(markup: string): Document {
  return new DOMParser().parseFromString(markup, 'image/svg+xml');
}

/** Count the pip `<circle>` elements rendered inside a group. */
function countPips(doc: Document, groupId: string): number {
  const group = doc.getElementById(groupId);
  return group ? group.querySelectorAll('circle').length : 0;
}

describe('pip engine', () => {
  describe('layoutPipsInGroup — region geometry', () => {
    it('emits exactly `count` pip elements within a region rect', () => {
      const doc = parseSvg(
        '<svg xmlns="http://www.w3.org/2000/svg">' +
          '<g id="armorPipsFR"><rect x="0" y="0" width="60" height="40"/></g>' +
          '</svg>',
      );

      layoutPipsInGroup(doc, doc.getElementById('armorPipsFR')!, 12);

      expect(countPips(doc, 'armorPipsFR')).toBe(12);
    });
  });

  describe('layoutPipsInGroup — alternate-clustering flag', () => {
    it('renders the requested pip count under standard layout', () => {
      const doc = parseSvg(
        '<svg xmlns="http://www.w3.org/2000/svg">' +
          '<g id="armorPipsFR"><rect x="0" y="0" width="80" height="60"/></g>' +
          '</svg>',
      );
      layoutPipsInGroup(doc, doc.getElementById('armorPipsFR')!, 20, {
        clustered: false,
      });
      expect(countPips(doc, 'armorPipsFR')).toBe(20);
    });

    it('renders the requested pip count under clustered layout', () => {
      const doc = parseSvg(
        '<svg xmlns="http://www.w3.org/2000/svg">' +
          '<g id="armorPipsFR"><rect x="0" y="0" width="80" height="60"/></g>' +
          '</svg>',
      );
      layoutPipsInGroup(doc, doc.getElementById('armorPipsFR')!, 20, {
        clustered: true,
      });
      expect(countPips(doc, 'armorPipsFR')).toBe(20);
    });

    it('clustered layout positions pips differently from standard layout', () => {
      // A wide, short single-row region: the grouped-by-five algorithm
      // packs pips into clusters of five with inter-group spacing,
      // which shifts coordinates relative to the even standard fill.
      const make = () =>
        parseSvg(
          '<svg xmlns="http://www.w3.org/2000/svg">' +
            '<g id="armorPipsFR"><rect x="0" y="0" width="200" height="10"/></g>' +
            '</svg>',
        );

      const standardDoc = make();
      const clusteredDoc = make();
      layoutPipsInGroup(
        standardDoc,
        standardDoc.getElementById('armorPipsFR')!,
        15,
        { clustered: false },
      );
      layoutPipsInGroup(
        clusteredDoc,
        clusteredDoc.getElementById('armorPipsFR')!,
        15,
        { clustered: true },
      );

      const positions = (doc: Document) =>
        Array.from(
          doc.getElementById('armorPipsFR')?.querySelectorAll('circle') ?? [],
        )
          .map((c) => `${c.getAttribute('cx')},${c.getAttribute('cy')}`)
          .join('|');

      // Both render 15 pips, but the clustering algorithm places them
      // at different coordinates than the even standard fill.
      expect(countPips(standardDoc, 'armorPipsFR')).toBe(15);
      expect(countPips(clusteredDoc, 'armorPipsFR')).toBe(15);
      expect(positions(standardDoc)).not.toBe(positions(clusteredDoc));
    });
  });

  describe('layoutPipsInGroup', () => {
    it('lays out pips against an already-resolved group element', () => {
      const doc = parseSvg(
        '<svg xmlns="http://www.w3.org/2000/svg">' +
          '<g id="armorPipsT"><rect x="0" y="0" width="50" height="30"/></g>' +
          '</svg>',
      );
      const group = doc.getElementById('armorPipsT')!;

      layoutPipsInGroup(doc, group, 6);

      expect(countPips(doc, 'armorPipsT')).toBe(6);
    });

    it('is a no-op for a zero count', () => {
      const doc = parseSvg(
        '<svg xmlns="http://www.w3.org/2000/svg">' +
          '<g id="armorPipsT"><rect x="0" y="0" width="50" height="30"/></g>' +
          '</svg>',
      );
      const group = doc.getElementById('armorPipsT')!;
      layoutPipsInGroup(doc, group, 0);
      expect(countPips(doc, 'armorPipsT')).toBe(0);
    });
  });
});
