/**
 * Wave-2 small-unit templated path — integration + fidelity tests.
 *
 * Covers:
 *  - the pip-count fidelity gate for infantry and battle armor (the
 *    rendered SVG's pip-element count matches the unit's stats);
 *  - the `try/catch` skeleton fallback on asset-load failure;
 *  - `renderTemplated` dispatch for the two Wave-2 unit types;
 *  - the silent-fallback guard — the rendered SVG carries a
 *    canonical-template marker absent from skeleton-renderer output.
 *
 * @spec openspec/changes/add-templated-infantry-battlearmor-record-sheets/specs/record-sheet-export/spec.md
 *   (Requirements: Wave-2 Pip-Count Fidelity Gate, Templated-Path
 *    Exercise Guard, Per-Type SVG Renderers)
 */

import type {
  IBattleArmorRecordSheetData,
  IBattleArmorTrooper,
  IInfantryRecordSheetData,
  IRecordSheetHeader,
} from '@/types/printing';

import { resetMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { PaperSize } from '@/types/printing';
import { UnresolvedInfantryWeaponError } from '@/utils/construction/infantry/infantryWeaponResolver';

import { renderBattleArmorSVG } from '../battleArmorRenderer';
import { writeInfantryNotes } from '../infantry/notes';
import { renderInfantrySVG } from '../infantryRenderer';
import {
  CANONICAL_TEMPLATE_MARKER,
  isTemplatedUnit,
  renderBattleArmorTemplated,
  renderInfantryTemplated,
  renderTemplated,
} from '../renderTemplated';

const mockFetch = jest.fn();
global.fetch = mockFetch;

/** The notes rect of mm-data 50f7efef `templates_us/conventional_infantry_platoon.svg`. */
const NOTES_BOX = {
  x: 3.4595354,
  y: 100.441,
  width: 110.14046,
  height: 42.345001,
};

/**
 * Build a minimal canonical-shaped `conventional_infantry_platoon`
 * template exposing `soldier_1..count` slots.
 */
function buildInfantryTemplate(soldierSlots: number): string {
  const slots: string[] = [];
  for (let j = 1; j <= soldierSlots; j++) {
    slots.push(
      `<image id="soldier_${j}" x="${j * 14}" y="9" width="13" height="29"/>`,
    );
  }
  const damage: string[] = [];
  for (let j = 1; j <= 30; j++) {
    damage.push(`<text id="damage_${j}"></text>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="576" height="756" viewBox="0 0 576 756">
  <text id="type"></text>
  <text id="bv"></text>
  <text id="armor_kit"></text>
  <text id="mp_1"></text>
  <text id="movement_mode_1"></text>
  <text id="mp_2_label" visibility="hidden">Movement MP:</text>
  <text id="mp_2" visibility="hidden">N/A</text>
  <text id="movement_mode_2_label" visibility="hidden">Mode:</text>
  <text id="movement_mode_2" visibility="hidden">N/A</text>
  <g><rect id="notes" x="${NOTES_BOX.x}" y="${NOTES_BOX.y}" width="${NOTES_BOX.width}" height="${NOTES_BOX.height}"/></g>
  ${damage.join('\n')}
  <g id="platoon">${slots.join('\n')}</g>
</svg>`;
}

/**
 * Build a minimal canonical-shaped `battle_armor_squad` template
 * exposing `pips_0..columns-1` trooper-column regions.
 */
function buildBattleArmorTemplate(columns: number): string {
  const regions: string[] = [];
  for (let i = 0; i < columns; i++) {
    regions.push(
      `<g id="col_${i}"><rect id="pips_${i}" x="${i * 200}" y="0" width="190" height="12"/></g>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="576" height="756" viewBox="0 0 576 756">
  <text id="type"></text>
  <text id="bv"></text>
  <text id="squad"></text>
  ${regions.join('\n')}
</svg>`;
}

/** Mock a successful template fetch returning `svg`. */
function mockTemplateOk(svg: string) {
  mockFetch.mockResolvedValue({
    ok: true,
    text: () => Promise.resolve(svg),
    headers: new Headers({ 'content-type': 'image/svg+xml' }),
  });
}

/** Mock a hard asset failure — every source returns 404. */
function mockTemplateFail() {
  mockFetch.mockResolvedValue({ ok: false, status: 404 });
}

function header(): IRecordSheetHeader {
  return {
    unitName: 'Fixture',
    chassis: 'Fixture',
    model: 'FX-1',
    tonnage: 3,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: 'Test',
    role: 'Infantry',
    battleValue: 100,
    cost: 100_000,
  };
}

function trooper(index: number, armorPips: number): IBattleArmorTrooper {
  return {
    index,
    armorPips,
    maximumArmorPips: armorPips,
    gunnery: 4,
    antiMech: 4,
  };
}

/** A 28-trooper foot rifle platoon fixture. */
function infantryFixture(platoonSize = 28): IInfantryRecordSheetData {
  return {
    unitType: 'infantry',
    header: header(),
    platoonSize,
    platoonComposition: { squads: 4, troopersPerSquad: 7 },
    motiveType: 'Foot',
    armorKit: 'None',
    primaryWeapon: {
      name: 'Rifle',
      damage: '1/10',
      infantryDamage: 0.28,
      minimumRange: 0,
      shortRange: 1,
      mediumRange: 2,
      longRange: 3,
    },
    secondaryWeapons: [],
    antiMechTraining: false,
    gunnery: 4,
    antiMech: 5,
  };
}

/** A Battle Armor squad fixture with the given per-trooper armor. */
function battleArmorFixture(
  armorByTrooper: readonly number[],
): IBattleArmorRecordSheetData {
  return {
    unitType: 'battlearmor',
    header: { ...header(), role: 'Battle Armor', battleValue: 105 },
    squadSize: armorByTrooper.length,
    troopers: armorByTrooper.map((armor, i) => trooper(i + 1, armor)),
    manipulators: { left: 'Battle Claw', right: 'Battle Claw' },
    jumpMP: 3,
    walkMP: 1,
    umuMP: 0,
    vtolMP: 0,
  };
}

/** Count `<circle>` pip elements in a rendered SVG string. */
function countCircles(svg: string): number {
  return (svg.match(/<circle\b/g) ?? []).length;
}

beforeEach(() => {
  mockFetch.mockReset();
  resetMmDataAssetService();
});

/** @spec openspec/specs/record-sheet-export/spec.md */
it.each(['Jump', 'Leg'])(
  'makes only occupied movement lines visible for %s infantry',
  async (declaration) => {
    mockTemplateOk(buildInfantryTemplate(30));
    const svg = await renderInfantryTemplated({
      ...infantryFixture(),
      movement: {
        declaration,
        groundMP: 1,
        jumpMP: declaration === 'Jump' ? 2 : 0,
        umuMP: 0,
      },
    });
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const jumping = declaration === 'Jump';
    for (const id of [
      'mp_2_label',
      'mp_2',
      'movement_mode_2_label',
      'movement_mode_2',
    ]) {
      expect(doc.getElementById(id)?.getAttribute('visibility')).toBe(
        jumping ? 'visible' : 'hidden',
      );
    }
    expect(doc.getElementById('mp_1')?.textContent).toBe(jumping ? '2' : '1');
    if (jumping) expect(doc.getElementById('mp_2')?.textContent).toBe('1');
  },
);

describe('infantry pip-count fidelity gate', () => {
  it('platoon pip-grid element count equals the trooper count', async () => {
    mockTemplateOk(buildInfantryTemplate(30));
    const svg = await renderInfantryTemplated(
      infantryFixture(28),
      PaperSize.LETTER,
    );
    // 28 platoon pip markers — one per occupied soldier slot.
    expect(countCircles(svg)).toBe(28);
  });

  it('a deliberately-wrong fixture fails the fidelity assertion', async () => {
    mockTemplateOk(buildInfantryTemplate(30));
    const svg = await renderInfantryTemplated(
      infantryFixture(20),
      PaperSize.LETTER,
    );
    // The fixture truly has 20 troopers; asserting 28 must fail.
    expect(countCircles(svg)).not.toBe(28);
    expect(countCircles(svg)).toBe(20);
  });
});

describe('battle armor pip-count fidelity gate', () => {
  it('per-trooper pip count equals each trooper armor + 1', async () => {
    mockTemplateOk(buildBattleArmorTemplate(6));
    // 5-trooper squad, 5 armor each -> 6 pips per column -> 30 total.
    const svg = await renderBattleArmorTemplated(
      battleArmorFixture([5, 5, 5, 5, 5]),
      PaperSize.LETTER,
    );
    expect(countCircles(svg)).toBe(5 * 6);
  });

  it('respects varied per-trooper armor values', async () => {
    mockTemplateOk(buildBattleArmorTemplate(6));
    // armor 3,8,10 -> pips 4,9,11 -> 24 total.
    const svg = await renderBattleArmorTemplated(
      battleArmorFixture([3, 8, 10]),
      PaperSize.LETTER,
    );
    expect(countCircles(svg)).toBe(4 + 9 + 11);
  });

  it('a deliberately-wrong fixture fails the fidelity assertion', async () => {
    mockTemplateOk(buildBattleArmorTemplate(6));
    const svg = await renderBattleArmorTemplated(
      battleArmorFixture([4, 4, 4, 4]),
      PaperSize.LETTER,
    );
    // The fixture truly renders 4 * 5 = 20 pips; asserting 30 must fail.
    expect(countCircles(svg)).not.toBe(30);
    expect(countCircles(svg)).toBe(4 * 5);
  });
});

describe('skeleton fallback on asset failure', () => {
  it('infantry degrades to the skeleton renderer on a hard asset failure', async () => {
    mockTemplateFail();
    const svg = await renderInfantryTemplated(
      infantryFixture(28),
      PaperSize.LETTER,
    );
    // The skeleton renderer always produces a non-empty SVG and never
    // carries the canonical-template marker.
    expect(svg).toContain('<svg');
    expect(svg).not.toContain(CANONICAL_TEMPLATE_MARKER);
  });

  it('battle armor degrades to the skeleton renderer on a hard asset failure', async () => {
    mockTemplateFail();
    const svg = await renderBattleArmorTemplated(
      battleArmorFixture([5, 5, 5, 5, 5]),
      PaperSize.LETTER,
    );
    expect(svg).toContain('<svg');
    expect(svg).not.toContain(CANONICAL_TEMPLATE_MARKER);
  });
});

describe('renderTemplated dispatch (Wave-2 unit types)', () => {
  it('routes an infantry payload through the infantry templated path', async () => {
    mockTemplateOk(buildInfantryTemplate(30));
    const svg = await renderTemplated(infantryFixture(7), PaperSize.LETTER);
    expect(svg).toContain(CANONICAL_TEMPLATE_MARKER);
    expect(countCircles(svg)).toBe(7);
  });

  it('routes a battle-armor payload through the BA templated path', async () => {
    mockTemplateOk(buildBattleArmorTemplate(6));
    const svg = await renderTemplated(
      battleArmorFixture([6, 6, 6, 6]),
      PaperSize.LETTER,
    );
    expect(svg).toContain(CANONICAL_TEMPLATE_MARKER);
    expect(countCircles(svg)).toBe(4 * 7);
  });
});

describe('silent-fallback guard', () => {
  it('isTemplatedUnit returns true for both Wave-2 families', () => {
    // The inverse of the Wave-1 exclusion behaviour.
    expect(isTemplatedUnit(infantryFixture())).toBe(true);
    expect(isTemplatedUnit(battleArmorFixture([5, 5, 5, 5]))).toBe(true);
  });

  it('templated infantry SVG carries the canonical-template marker', async () => {
    mockTemplateOk(buildInfantryTemplate(30));
    const templated = await renderInfantryTemplated(
      infantryFixture(28),
      PaperSize.LETTER,
    );
    // Marker present on the template path...
    expect(templated).toContain(CANONICAL_TEMPLATE_MARKER);
    // ...and ABSENT from the skeleton renderer's output — so a silent
    // fallback would be caught.
    const skeleton = renderInfantrySVG(infantryFixture(28));
    expect(skeleton).not.toContain(CANONICAL_TEMPLATE_MARKER);
  });

  it('templated battle-armor SVG carries the canonical-template marker', async () => {
    mockTemplateOk(buildBattleArmorTemplate(6));
    const templated = await renderBattleArmorTemplated(
      battleArmorFixture([5, 5, 5, 5, 5]),
      PaperSize.LETTER,
    );
    expect(templated).toContain(CANONICAL_TEMPLATE_MARKER);
    const skeleton = renderBattleArmorSVG(battleArmorFixture([5, 5, 5, 5, 5]));
    expect(skeleton).not.toContain(CANONICAL_TEMPLATE_MARKER);
  });
});

// Notes text metrics for the canvas the notes fitter measures with: Times-like
// and a little wide (advance 0.5 em, ascent 0.9 em, descent 0.22 em).
const ASCENT = 0.9;
const DESCENT = 0.22;
const metricWidth = (text: string, size: number) => text.length * size * 0.5;
function mockNotesMetrics() {
  const context = {
    font: '',
    measureText(text: string) {
      const size = parseFloat(this.font);
      return {
        width: metricWidth(text, size),
        fontBoundingBoxAscent: ASCENT * size,
        fontBoundingBoxDescent: DESCENT * size,
      };
    },
  };
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(
      context as unknown as ReturnType<HTMLCanvasElement['getContext']>,
    );
}

describe('unresolved infantry weapon', () => {
  beforeEach(mockNotesMetrics);
  afterEach(() => jest.restoreAllMocks());

  const message =
    "Infantry weapon 'no-such-weapon' / 'Phaser' is not an editor or catalog infantry weapon";
  const unresolved = (): IInfantryRecordSheetData => ({
    ...infantryFixture(28),
    header: { ...header(), battleValue: undefined },
    primaryWeapon: { name: 'Phaser', damage: '-', unresolved: message },
  });

  it('templated sheet: BV unavailable, damage row dashes, weapon named in notes', async () => {
    mockTemplateOk(buildInfantryTemplate(30));
    const svg = await renderInfantryTemplated(unresolved(), PaperSize.LETTER);
    expect(svg).toContain(CANONICAL_TEMPLATE_MARKER);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.getElementById('bv')?.textContent).toBe('unavailable');
    for (let j = 1; j <= 30; j++)
      expect(doc.getElementById(`damage_${j}`)?.textContent).toBe('-');
    const notes = doc.getElementById('notes')?.parentNode?.textContent;
    expect(notes).toBe(message);
  });

  it('skeleton sheet names the weapon and prints no number for it', () => {
    const svg = renderInfantrySVG(unresolved());
    expect(svg).toContain('BV unavailable');
    expect(svg).toContain('>Phaser<');
    expect(svg).toContain('Dmg: -  Sht: -  Med: -  Lng: -');
  });
});

describe('infantry notes fit the notes box', () => {
  beforeEach(mockNotesMetrics);
  afterEach(() => jest.restoreAllMocks());

  const reason = (id: string, name?: string) =>
    new UnresolvedInfantryWeaponError({ id, name }).message;
  // Longest real ids and names (catalog java-registry.json; neither resolves
  // as an infantry weapon, the kit because it has no damage or range).
  const KIT = reason(
    'lyran-alliance-lyran-commonwealth-3060-infantry-kit-registry',
    'Lyran Alliance/Lyran Commonwealth (3060+) Infantry Kit',
  );
  const SECOND_KIT = reason(
    'fed-suns-fed-commonwealth-infantry-kit-3030-3066-registry',
    'Fed Suns/Fed Commonwealth Infantry Kit (3030-3066)',
  );
  const LONGEST_WEAPON = reason(
    'sniper-rifle-minolta-9000-advanced-sniper-system-registry',
    'Sniper Rifle (Minolta 9000 Advanced Sniper System)',
  );
  const NAME_200 = 'Experimental Plasma Phaser '.repeat(8).slice(0, 200);
  const LONG_200 = reason('long-phaser', NAME_200);
  const TOKEN_200 = reason('X'.repeat(200));

  const withNotes = (
    primary: string,
    secondary?: string,
  ): IInfantryRecordSheetData => ({
    ...infantryFixture(28),
    header: { ...header(), battleValue: undefined },
    primaryWeapon: { name: 'Unknown', damage: '-', unresolved: primary },
    secondaryWeapons: secondary
      ? [
          {
            name: 'Unknown',
            damage: '-',
            unresolved: secondary,
            perTrooperRatio: 0,
            count: 2,
          },
        ]
      : [],
  });

  /** Render, then measure each notes line with the mocked metrics. */
  async function renderNotes(data: IInfantryRecordSheetData) {
    mockTemplateOk(buildInfantryTemplate(30));
    const svg = await renderInfantryTemplated(data, PaperSize.LETTER);
    expect(svg).toContain(CANONICAL_TEMPLATE_MARKER);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const block = doc.getElementById('notes')?.parentNode as Element;
    const text = block.querySelector('text') as Element;
    const fontSize = Number(text.getAttribute('font-size'));
    const lines = Array.from(text.querySelectorAll('tspan')).map((tspan) => {
      const x = Number(tspan.getAttribute('x'));
      const y = Number(tspan.getAttribute('y'));
      return {
        text: tspan.textContent ?? '',
        left: x,
        right: x + metricWidth((tspan.textContent ?? '').trimEnd(), fontSize),
        top: y - ASCENT * fontSize,
        bottom: y + DESCENT * fontSize,
      };
    });
    return { fontSize, lines, content: block.textContent };
  }

  function expectInsideBox(
    lines: Awaited<ReturnType<typeof renderNotes>>['lines'],
  ) {
    // One unit in from every edge: room for the browser's whole-pixel
    // rounding of font ascent and descent at its render scale.
    const { x, y, width, height } = NOTES_BOX;
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.left).toBeGreaterThanOrEqual(x + 1);
      expect(line.right).toBeLessThanOrEqual(x + width - 1);
      expect(line.top).toBeGreaterThanOrEqual(y + 1);
      expect(line.bottom).toBeLessThanOrEqual(y + height - 1 + 1e-9);
    }
  }

  it('a mid-length reference takes the MegaMekLab (fontHeight + 1) step to 5.76', async () => {
    // At 6.76 this would still wrap inside the box after a 0.25 shrink or two;
    // PrintInfantry's estimate (height < (fontHeight + 1) * width / boxWidth)
    // drops a whole point first, and the port follows it.
    const mid = reason(
      'no-such-weapon',
      'Plasma Phaser Carbine Mk II Field Refit Davion Guards Pattern Republic Remnant Upgrade',
    );
    const notes = await renderNotes(withNotes(mid));
    expect(notes.content).toBe(mid);
    expectInsideBox(notes.lines);
    expect(notes.fontSize).toBe(5.76);
  });

  it('keeps one unit of the box free above and below a single line', () => {
    const doc = new DOMParser().parseFromString(
      '<svg xmlns="http://www.w3.org/2000/svg"><g><rect id="notes" x="0" y="0" width="110" height="9"/></g></svg>',
      'image/svg+xml',
    );
    writeInfantryNotes(doc, ['Phaser']);
    const text = doc.querySelector('text') as Element;
    const size = Number(text.getAttribute('font-size'));
    const baseline = Number(text.querySelector('tspan')?.getAttribute('y'));
    // 6.76 needs a 7.57 line: too tall for the 7 units inside the margins.
    expect(size).toBeLessThan(6.76);
    expect(baseline - ASCENT * size).toBeGreaterThanOrEqual(1);
    expect(baseline + DESCENT * size).toBeLessThanOrEqual(8);
  });

  const notesDoc = () =>
    new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg"><g><rect id="notes" x="${NOTES_BOX.x}" y="${NOTES_BOX.y}" width="${NOTES_BOX.width}" height="${NOTES_BOX.height}"/></g></svg>`,
      'image/svg+xml',
    );

  it('estimates on the full rect, then shrinks in 0.25 pt steps from 6.76', () => {
    // 31 four-letter words, 154 chars. PrintInfantry's estimate on the full
    // rect keeps 6.76 (42.345 >= 40.51); on the inset rect it would drop to
    // 5.76. At 6.76 and 6.51 six words fit a line, so six lines overflow;
    // at 6.26 seven fit, five lines, inside. A 1 pt step would land on 5.76.
    const doc = notesDoc();
    writeInfantryNotes(doc, [Array(31).fill('abcd').join(' ')]);
    const text = doc.querySelector('text') as Element;
    expect(Number(text.getAttribute('font-size'))).toBeCloseTo(6.26, 10);
    expect(text.querySelectorAll('tspan')).toHaveLength(5);
  });

  it('refuses a canvas without font-height metrics instead of writing NaN', () => {
    jest.restoreAllMocks();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      measureText: () => ({ width: 10 }),
    } as unknown as ReturnType<HTMLCanvasElement['getContext']>);
    expect(() => writeInfantryNotes(notesDoc(), ['Phaser'])).toThrow(
      'Could not measure infantry notes font height',
    );
  });

  it('a short reference keeps MegaMekLab FONT_SIZE_MEDIUM 6.76', async () => {
    const short = reason('no-such-weapon', 'Phaser');
    const notes = await renderNotes(withNotes(short));
    expect(notes.fontSize).toBe(6.76);
    expect(notes.content).toBe(short);
    expectInsideBox(notes.lines);
  });

  it.each([
    ['the longest real reference (catalog kit, 60/54 chars)', KIT, 5.76],
    ['the longest real weapon (57/50 chars)', LONGEST_WEAPON, 5.76],
  ])(
    '%s shrinks one MegaMekLab step and fits, the slug broken at hyphens',
    async (_label, primary, size) => {
      const notes = await renderNotes(withNotes(primary));
      expect(notes.content).toBe(primary);
      expectInsideBox(notes.lines);
      expect(notes.fontSize).toBe(size);
      const breaks = notes.lines.slice(0, -1).map((line) => line.text.at(-1));
      expect(breaks).toContain('-');
      for (const end of breaks) expect([' ', '-']).toContain(end);
    },
  );

  it.each([
    // MegaMekLab's floor of 5 fits these two...
    ['a 200-character name', [LONG_200], 5],
    ['a 200-character unbroken id', [TOKEN_200], 5],
    // ...this one needs four further 0.25 steps.
    ['two unresolved weapons, primary and secondary', [KIT, SECOND_KIT], 4],
  ])(
    '%s fits the box with the full reference kept',
    async (_label, refs, size) => {
      expect(NAME_200).toHaveLength(200);
      const notes = await renderNotes(withNotes(refs[0], refs[1]));
      expect(notes.content).toBe(refs.join(' '));
      expectInsideBox(notes.lines);
      expect(notes.fontSize).toBe(size);
    },
  );

  it('a resolved platoon writes no notes and measures nothing', async () => {
    mockTemplateOk(buildInfantryTemplate(30));
    const svg = await renderInfantryTemplated(
      infantryFixture(28),
      PaperSize.LETTER,
    );
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.getElementById('notes')?.parentNode?.textContent?.trim()).toBe(
      '',
    );
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
  });
});
