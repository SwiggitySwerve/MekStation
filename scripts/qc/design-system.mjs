/**
 * Corners, spacing steps, edges and text sizes of the app come from one short list
 * (`src/components/ui/DESIGN-SYSTEM.md`). This check reads the classes of the
 * components and pages and the style sheets beside them, and reports:
 *   1. a corner other than tag, control and box;
 *   2. a padding, margin or gap between the steps;
 *   3. an edge drawn with a surface or border colour of the theme instead of
 *      `edge-box` or `edge-press`;
 *   4. a text size other than the five of the type table, or a weight other
 *      than normal and semibold.
 *
 * Coloured edges (a warning, a side, a slot) carry a meaning and are free.
 * Not seen: a class name put together at run time. Review looks at that.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOTS = ['src/components/', 'src/pages/', 'src/pages-modules/'];
/** What follows other rules, and why. */
const OUTSIDE = [
  [
    (file) =>
      file.startsWith('src/components/unit-card/') ||
      file.endsWith('/preview/QuickSheet.tsx'),
    'A sheet for print has the measures of paper.',
  ],
  [
    (file) => /^src\/pages\/(?:e2e|api)\/|\/test-pages\//.test(file),
    'No player opens it.',
  ],
];

/** One class or value in one file that stays off the steps, and why. */
const EXCEPTIONS = {
  'src/components/gameplay/battleDemo/DemoActionSheet.tsx': {
    'text-[length:min(.8125rem,4.75cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoAttackPair.tsx': {
    'text-[.85em]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoHeatTable.tsx': {
    'text-[length:min(.875rem,max(13px,4.4cqi))]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[.9em]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoInspector.timeline.tsx': {
    'text-[length:min(.875rem,5cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[min(0.6875rem,18px)]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[min(0.6875rem,14px)]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoInspector.tsx': {
    'text-[length:min(.875rem,5cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoNarration.tsx': {
    'text-[length:min(1.125rem,5.45cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[length:min(1.125rem,6.25cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[length:min(.875rem,4.45cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[length:min(.9375rem,5.8cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[0.8125rem]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoPhaseRail.tsx': {
    'text-[0.8125rem]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/pages-modules/gameplay/GuidedBattlePage.tsx': {
    'text-[0.6875rem]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[length:min(1.125rem,5.3cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
    'text-[length:min(.875rem,4.6cqi)]':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/WeaponRow.module.css': {
    '0.6875rem': 'The readout fits a fixed column in the weapon list.',
  },
  'src/components/gameplay/battleDemo/DemoActionLine.module.css': {
    'min(0.875rem, 4.5cqi)':
      'The guided battle scales this line to its column so it stays with the action.',
    'min(0.8125rem, 3.95cqi)':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoDamageTable.module.css': {
    'min(0.875rem, max(13px, 4.9cqi))':
      'The guided battle scales this line to its column so it stays with the action.',
    '0.9em':
      'The guided battle scales this line to its column so it stays with the action.',
    '0.94em':
      'The guided battle scales this line to its column so it stays with the action.',
    'min(1rem, 5.6cqi)':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/battleDemo/DemoSheet.module.css': {
    'min(1rem, 5.6cqi)':
      'The guided battle scales this line to its column so it stays with the action.',
    'min(0.875rem, max(13px, 4.3cqi))':
      'The guided battle scales this line to its column so it stays with the action.',
  },
  'src/components/gameplay/compactBattle/MapTools.module.css': {
    0: 'The button speaks its name and shows only its icon.',
  },
  'src/components/audit/replay/PhaseChangeMarkers.tsx': {
    'border-slate-200/80': 'A turn on the time line: a mark, not an edge.',
    'border-slate-400/60': 'A phase on the time line: a mark, not an edge.',
  },
  'src/components/customizer/armor/shared/VariantStyles.tsx': {
    'border-slate-600/50': 'Part of a drawing style that the player picks.',
  },
  'src/components/customizer/shared/ValidationSummary.tsx': {
    'text-[min(0.75rem,12px)]':
      'A label in a column of fixed width: larger text would only cut it.',
  },
  'src/components/customizer/preview/PreviewToolbar.tsx': {
    'pr-[36px]': 'Room for the arrow in the field.',
  },
  'src/components/customizer/tabs/overview/TonnageBreakdownBar.tsx': {
    'border-surface-base': 'The gap between two parts of a bar.',
  },
  'src/components/units/UnitQuirkSummary.tsx': {
    'border-slate-400': 'The colour of an unknown quirk, beside green and red.',
  },
  'src/components/ui/SearchField.tsx': {
    'pl-9': 'Room for the magnifier in the field.',
    'pr-11': 'Room for the clear button in the field.',
  },
  'src/components/ui/Input.tsx': {
    'pr-9': 'Room for the arrow in the field.',
  },
  'src/components/customizer/dialogs/UnitLoadDialog.parts.tsx': {
    'pr-10': 'Room for the arrow that sorts the column.',
  },
  'src/components/customizer/fluff/FluffFields.tsx': {
    'pr-11': 'Room for the remove button in the field.',
  },
  'src/components/customizer/UnitEditorWithRouting.tsx': {
    'pb-14': 'The bar at the bottom of a phone covers this much.',
  },
  'src/components/customizer/CustomizerWorkbench.module.css': {
    '36px': 'Lines up with the words after the icon of the row above.',
  },
  'src/components/gameplay/soloDesk/deployment/UnitChoice.tsx': {
    'ml-9': 'Lines up with the words after the check box above.',
  },
  'src/components/campaign/options/PriceGroupCell.tsx': {
    'pl-[5.75rem]': 'Lines up with the field after its label.',
  },
};

const CORNERS = /^(?:tag|control|box|full|none)$/;
/** Multiples of 4 px. 0.5 is for tags and dense rows, px for lines that overlap. */
const STEPS = new Set(['0', '0.5', '1', '2', '3', '4', '6', '8', 'px', 'auto']);
const PIXELS = new Set([0, 2, 4, 8, 12, 16, 24, 32]);

const CORNER_RE =
  /^rounded(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee)(?=-|$))?(?:-(.+))?$/;
const SPACE_RE =
  /^-?(?:p[xytblrse]?|m[xytblrse]?|gap(?:-[xy])?|space-[xy])-(\d[\d.]*|px|auto|\[.+\])$/;
const EDGE_RE =
  /^(?:border|divide|ring|outline)(?:-[trblxyse])?-(?:border-theme|surface|gray|slate|zinc|neutral|stone)\b/;
/** `text-` and a size; a colour (`text-accent`, `text-[#fff]`) is free. */
const SIZE_RE =
  /^text-(?:base|lg|\d?xl|\[(?!#|var\(--|color:|rgb|color-mix)[^\]]*\d(?:px|r?em|%|cq|v[wh])[^\]]*\])(?:\/.+)?$/;
const WEIGHT_RE =
  /^font-(?:thin|extralight|light|medium|bold|extrabold|black|\[\d+\])$/;
/** 12, 14, 16, 20 and 28 px. */
const SIZES = new Set([12, 14, 16, 20, 28]);
const SIZE_NAMES =
  'text-xs (12), text-sm (14), text-card (16), text-section (20) or text-page (28)';

const onStep = (value, unit) =>
  PIXELS.has(Number(value) * (unit === 'rem' ? 16 : 1));

/** Lengths in a CSS value that are off the steps. Safe areas and sums are free. */
function lengthsOff(value) {
  if (/\b(?:calc|max|min|clamp|env|var)\(/.test(value)) return [];
  return [...value.matchAll(/(\d*\.?\d+)(px|rem)\b/g)]
    .filter(([, number, unit]) => !onStep(number, unit))
    .map(([text]) => text);
}

/** What is wrong with one class, or null. */
function faultOf(token) {
  const states = token.match(/^(?:(?:[^\s[\]:]|\[[^\]]*\])+:)*/)[0];
  const name = token.slice(states.length).replace(/^!|!$/g, '');
  const corner = CORNER_RE.exec(name);
  if (corner && !CORNERS.test(corner[1] ?? ''))
    return [name, 'Corner', 'rounded-tag, rounded-control or rounded-box'];
  const space = SPACE_RE.exec(name);
  if (space) {
    const value = space[1];
    const good = value.startsWith('[')
      ? lengthsOff(value).length === 0
      : STEPS.has(value);
    if (!good) return [name, 'Space', '4, 8, 12, 16, 24 or 32 px'];
  }
  if (EDGE_RE.test(name) && !/hover:|focus|active:/.test(states))
    return [name, 'Edge', 'border-edge-box or border-edge-press'];
  if (SIZE_RE.test(name)) return [name, 'Text size', SIZE_NAMES];
  if (WEIGHT_RE.test(name))
    return [name, 'Text weight', 'font-normal or font-semibold'];
  return null;
}

/** Class lists of a module: its strings, without the text people read. */
function* classLists(code) {
  let line = 1;
  for (const text of code.split('\n')) {
    const tokens = text.split(/["'`\s{}]+/).filter(Boolean);
    // A lone "rounded" is a class only among other classes: "a number is
    // rounded down" is a sentence.
    const classes = tokens.filter((t) => /^[!\w[\]:-]+-[\w[]/.test(t)).length;
    for (const token of tokens)
      if (token !== 'rounded' || (classes > 0 && /["'`]/.test(text)))
        yield { line, token };
    line++;
  }
}

function* sheetFaults(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, (c) =>
    c.replace(/[^\n]/g, ' '),
  );
  let line = 0;
  for (const text of clean.split('\n')) {
    line++;
    const rule =
      /^\s*(border[a-z-]*|padding[a-z-]*|margin[a-z-]*|(?:row-|column-)?gap|font-(?:size|weight)):\s*(.+?);?\s*$/.exec(
        text,
      );
    if (!rule) continue;
    const [, property, value] = rule;
    if (property === 'font-weight') {
      if (
        !/^(?:400|600|normal|inherit|var\(.+\))$/.test(
          value.replace(/\s*!important$/, ''),
        )
      )
        yield [line, value, 'Text weight', '400 or 600'];
    } else if (property === 'font-size') {
      const [, number, unit] = /^([\d.]+)(px|rem)\b/.exec(value) ?? [];
      if (
        !/^(?:inherit|var\(.+\))/.test(value) &&
        !SIZES.has(number * (unit === 'rem' ? 16 : 1))
      )
        yield [line, value, 'Text size', '12, 14, 16, 20 or 28 px'];
    } else if (property.endsWith('radius')) {
      for (const [size, number, unit] of value.matchAll(
        /(\d*\.?\d+)(px|rem)\b/g,
      ))
        if (
          ![0, 4, 8, 12, 999, 9999].includes(number * (unit === 'rem' ? 16 : 1))
        )
          yield [line, size, 'Corner', '4, 8 or 12 px'];
    } else if (property.startsWith('border')) {
      const colour =
        /var\(--(?:border-(?:subtle|default)|surface)[\w-]*\)/.exec(value);
      if (colour)
        yield [line, colour[0], 'Edge', 'var(--edge-box) or var(--edge-press)'];
    } else
      for (const size of lengthsOff(value))
        yield [line, size, 'Space', '4, 8, 12, 16, 24 or 32 px'];
  }
}

function sheetsIn(root) {
  return ROOTS.flatMap((dir) => {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) return [];
    return fs
      .readdirSync(full, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .map((file) => `${dir}${file.replaceAll('\\', '/')}`);
  });
}

const applies = (file) =>
  ROOTS.some((dir) => file.startsWith(dir)) &&
  !OUTSIDE.some(([covers]) => covers(file));

/** `visit` takes a module with its comments blanked; `finish` the sheets. */
export function openDesignSystem(root, report) {
  const met = new Set();
  const add = (file, line, name, kind, instead) => {
    if (EXCEPTIONS[file]?.[name]) met.add(`${file} ${name}`);
    else
      report(
        'design-system',
        file,
        line,
        `${kind} outside the system: ${name}. Use ${instead} (src/components/ui/DESIGN-SYSTEM.md).`,
      );
  };
  return {
    visit(file, code) {
      if (!applies(file)) return;
      for (const { line, token } of classLists(code)) {
        const fault = faultOf(token);
        if (fault) add(file, line, ...fault);
      }
    },
    finish() {
      for (const file of sheetsIn(root).filter(applies))
        for (const [line, ...fault] of sheetFaults(
          fs.readFileSync(path.join(root, file), 'utf8'),
        ))
          add(file, line, ...fault);
      for (const [file, names] of Object.entries(EXCEPTIONS))
        for (const name of Object.keys(names))
          if (
            fs.existsSync(path.join(root, file)) &&
            !met.has(`${file} ${name}`)
          )
            report(
              'design-system',
              file,
              1,
              `Listed for "${name}" in scripts/qc/design-system.mjs, but no longer has it. Take it off the list.`,
            );
    },
  };
}
