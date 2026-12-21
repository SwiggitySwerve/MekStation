/**
 * Local, self-contained browser for candidate evidence. Only the selected
 * sheet is requested, so opening the report does not read every image.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { MiniatureLevel } from '@/components/gameplay/miniatureAssets/format';

import { REVIEW_CONTROLS } from './reviewControls';
import { GALLERY_SHEET } from './reviewLayout';
import { stockCategories, stockFindings } from './reviewStock';
import { REVIEW_STYLES } from './reviewStyles';

/** Stock hardware in degrees and model units. Missing measurements have
 * an explicit reason and render as a dash, never as zero. */
export interface IStockAlignment {
  readonly level?: MiniatureLevel;
  readonly instanceId?: string;
  readonly seat: string;
  readonly style: string;
  readonly source?: string;
  readonly yaw: number | null;
  readonly pitch: number | null;
  readonly roll: number | null;
  /** For angled plates with a distinct drill direction, in chassis degrees. */
  readonly bore?: { readonly yaw: number | null; readonly pitch: number };
  readonly width: number | null;
  readonly height: number | null;
  readonly depth: number | null;
  readonly issue?: string;
  /** Projected weapon bounds in local camera-cell pixels, before occlusion. */
  readonly focus?: Partial<
    Record<
      (typeof GALLERY_SHEET.cameras)[number]['key'],
      {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      }
    >
  >;
}

/** Position on the displayed custom assembly, including the loss shown on its sheet. */
export interface ISwapAlignment extends IStockAlignment {
  readonly level: MiniatureLevel;
  readonly instanceId: string;
  readonly section: string;
  readonly lost: boolean;
}

export interface IReviewRow {
  readonly referenceId: string;
  readonly chassis: string;
  readonly modelId: string;
  readonly configuration: string;
  readonly stockId: string;
  readonly variantIds: readonly string[];
  readonly variants: number;
  readonly clear: number;
  readonly seats: number;
  readonly removed: number;
  readonly issues: readonly string[];
  readonly views: boolean;
  readonly alignment?: readonly IStockAlignment[];
  readonly customAlignment?: readonly ISwapAlignment[];
  readonly checks?: {
    readonly removals: boolean;
    readonly sections: boolean;
    readonly custom: boolean;
    readonly registration: boolean;
    readonly geometry: boolean;
    readonly paired: number;
    readonly requested: number;
  };
  readonly error?: string;
}

interface IReviewSummary {
  readonly bodies: number;
  readonly allStock: number;
  readonly registration: number;
  readonly ready: number;
  readonly variants: number;
  readonly clear: number;
  readonly failed: number;
  readonly paired: number;
  readonly requested: number;
  readonly removals: number;
  readonly sections: number;
  readonly custom: number;
  readonly geometry: number;
}

export function summarizeGalleryReview(
  rows: readonly IReviewRow[],
): IReviewSummary {
  const totals = {
    bodies: rows.length,
    allStock: 0,
    registration: 0,
    ready: 0,
    variants: 0,
    clear: 0,
    failed: 0,
    paired: 0,
    requested: 0,
    removals: 0,
    sections: 0,
    custom: 0,
    geometry: 0,
  };
  for (const row of rows) {
    totals.variants += row.variants;
    if (row.error !== undefined) {
      totals.failed++;
      continue;
    }
    if (!row.checks) continue;
    if (allStockClear(row)) totals.allStock++;
    if (reviewStatus(row, false).filters.includes('geometry')) totals.ready++;
    totals.clear += row.clear;
    totals.paired += row.checks.paired;
    totals.requested += row.checks.requested;
    for (const key of [
      'removals',
      'sections',
      'custom',
      'registration',
      'geometry',
    ] as const) {
      if (row.checks[key]) totals[key]++;
    }
  }
  return totals;
}

function allStockClear(row: IReviewRow) {
  return row.variants > 0 && row.clear === row.variants;
}

function measuredAxis(mount: IStockAlignment) {
  return (
    !mount.issue &&
    (mount.source === 'Measured launcher' ||
      mount.source === 'Measured barrel' ||
      mount.source === 'Measured pod' ||
      mount.source === 'Measured grip' ||
      mount.source === 'Measured wrist rail') &&
    [mount.yaw, mount.pitch, mount.roll].every(Number.isFinite)
  );
}

/** A browsing aid only. Ignore sub-degree noise, estimates and suspect fits. */
const minimumTurn = 1;
function measuredTurn(mount: IStockAlignment) {
  return (
    measuredAxis(mount) &&
    [mount.yaw, mount.pitch, mount.roll].some(
      (angle) => angle !== null && Math.abs(angle) >= minimumTurn,
    )
  );
}

/** Match each depicted weapon by identity across levels. Two copies of
 * one reading or an empty set must never stand in for a complete scan. */
function completeMeasurements({ checks, alignment }: IReviewRow) {
  if (!checks?.requested || alignment?.length !== 2 * checks.requested)
    return false;
  const board = new Map<string, IStockAlignment>();
  for (const m of alignment) {
    if (
      !m.instanceId ||
      !measuredAxis(m) ||
      ![m.width, m.height, m.depth].every(
        (value) => value !== null && Number.isFinite(value) && value > 0,
      )
    )
      return false;
    if (m.level === 'board') {
      if (board.has(m.instanceId)) return false;
      board.set(m.instanceId, m);
    } else if (m.level !== 'studio') return false;
  }
  if (board.size !== checks.requested) return false;
  for (const m of alignment) {
    if (m.level !== 'studio') continue;
    const match = board.get(m.instanceId!);
    if (
      !match ||
      match.seat !== m.seat ||
      match.style !== m.style ||
      match.source !== m.source
    )
      return false;
    board.delete(m.instanceId!);
  }
  return board.size === 0;
}

function reviewStatus(
  row: IReviewRow,
  hasTurn: boolean,
  stock = stockFindings(row),
) {
  const { error, checks, issues } = row;
  if (error !== undefined)
    return { badge: 'Preparation failed', filters: ['failed'], reasons: [] };
  if (!checks) return { badge: 'Checks unavailable', filters: [], reasons: [] };
  const filters: string[] = [
    ...new Set(stock.flatMap((entry) => entry.problems.map((p) => p.key))),
  ];
  const reasons: string[] = [];
  if (!checks.removals) {
    filters.push('removals');
    reasons.push(
      'Check printed weapon removal. Compare the artist model with After removal for leftover barrels or launchers.',
    );
  }
  if (issues.some((issue) => issue.startsWith('strip-unlabeled:')))
    reasons.push(
      'Verify the artist variant. The print has no confirmed stock ID.',
    );
  if (issues.some((issue) => /(^|:)strip-ambiguous:/.test(issue)))
    reasons.push(
      'Ambiguous weapon match. Check which printed parts belong to each socket.',
    );
  // Older reports may provide only an aggregate count. Keep those rows in
  // the general review queue without attributing a specific placement error.
  const unexplained =
    !allStockClear(row) &&
    (!row.variants || row.variants - row.clear > stock.length);
  if (
    unexplained ||
    filters.includes('stock-placement') ||
    !checks.custom ||
    !checks.registration
  )
    filters.push('placement');
  if (!checks.registration)
    reasons.push(
      'Check weapon size and socket alignment at both detail levels.',
    );
  if (unexplained)
    reasons.push(
      'Check stock weapon placement. The report does not identify every cause.',
    );
  if (!checks.custom) reasons.push('Check custom weapon placement.');
  if (!checks.sections) {
    filters.push('sections');
    reasons.push('Check section cuts and damage.');
  }
  const flagged = row.alignment?.filter((weapon) => weapon.issue) ?? [];
  if (hasTurn) filters.push('turned');
  const complete = completeMeasurements(row);
  if (!complete || !checks.registration) filters.push('alignment');
  if (!complete && !flagged.length)
    reasons.push(
      'Incomplete stock measurements. Compare each weapon on both detail levels.',
    );
  if (flagged.length) {
    const levels = [...new Set(flagged.map((m) => m.level).filter(Boolean))];
    const where = levels.length ? ' in ' + levels.join(' and ') : '';
    reasons.push(
      'Inspect flagged stock mounts' + where + ' (' + flagged.length + ').',
    );
  }
  const ready = checks.geometry && !stock.length && !reasons.length;
  if (ready) filters.push('geometry');
  if (!ready && !stock.length && reasons.length === 0)
    reasons.push('Review the remaining geometry issues below.');
  return {
    badge: ready ? 'Geometry clear' : 'Needs attention',
    filters,
    reasons,
  };
}

export function renderGalleryReview(rows: readonly IReviewRow[]): string {
  for (const { referenceId } of rows) {
    if (
      typeof referenceId !== 'string' ||
      !/^[a-z0-9][a-z0-9._-]*$/i.test(referenceId)
    )
      throw Error('Invalid review path component ' + referenceId);
  }
  const totals = summarizeGalleryReview(rows);
  if (!Object.values(totals).every(Number.isFinite))
    throw Error('Invalid gallery review totals');
  const candidates = rows.map((row) => {
    const alignment = row.alignment?.map((mount) => ({
      ...mount,
      turned: measuredTurn(mount),
    }));
    const stock = stockFindings(row);
    const status = reviewStatus(row, !!alignment?.some((m) => m.turned), stock);
    return { ...row, alignment, status, stock };
  });
  const affected = candidates.flatMap((row) => row.stock);
  const stockTotals = stockCategories
    .map(({ key, summary }) => {
      const count = new Set(
        affected
          .filter((entry) => entry.problems.some((p) => p.key === key))
          .map((entry) => entry.id),
      ).size;
      return count
        ? `<span>${count} stock design${count === 1 ? '' : 's'} with ${summary}</span>`
        : '';
    })
    .join('');
  const stockFilters = stockCategories
    .map(({ key, label }) => `<option value="${key}">${label}</option>`)
    .join('');
  // No user data goes into markup. Escaping '<' also prevents a closing
  // script tag from terminating this inert JSON element in the HTML parser.
  const records = JSON.stringify(candidates).replaceAll('<', '\\u003c');
  const stages = GALLERY_SHEET.stages
    .filter(({ key }) => key !== 'original')
    .map(
      ({ key, title, x }) =>
        `<option value="${key}" data-x="${x}"${key === 'stock' ? ' selected' : ''}>${title}</option>`,
    )
    .join('');
  const cameras = GALLERY_SHEET.cameras
    .map(
      ({ key, title, y }) =>
        `<option value="${key}" data-y="${y}">${title}</option>`,
    )
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gallery fit review</title>
<style>${REVIEW_STYLES}</style>
</head>
<body>
<header><h1>Gallery fit review</h1><output id="count"></output></header>
<div class="totals" role="group" aria-label="Full gallery review totals">
  <span>${totals.ready} of ${totals.bodies} chassis ready for visual review</span>
  <span>${totals.allStock} of ${totals.bodies} chassis clear on every stock variant</span>
  <span>${totals.clear} of ${totals.variants} stock variants clear</span>
  <span>${totals.paired} of ${totals.requested} hardware removals paired</span>
  <span>${totals.sections} of ${totals.bodies} bodies passed damage checks</span>
  <span>${totals.geometry} of ${totals.bodies} bodies passed geometry checks</span>
  <span>Preparation errors (${totals.failed})</span>
  ${stockTotals}
</div>
<p class="scope">Placement is independent of printed weapon removal. A clear fit passed placement at both detail levels. These checks grant no release approval.</p>
<nav aria-label="Browse candidates">
  <label>Search<input id="query" type="search" placeholder="Model or issue" title="Search chassis, variants, stock weapons, mounts or issues"></label>
  <label>Filter by result<select id="category">
    <option value="all">All candidates</option>
    <option value="removals">Removal problems</option>
    ${stockFilters}
    <option value="placement">Size or placement problems</option>
    <option value="alignment">Alignment problems</option>
    <option value="turned">Turned weapons (measured ≥${minimumTurn}°)</option>
    <option value="sections">Section cut problems</option>
    <option value="geometry">Ready for visual review</option>
    <option value="failed">Preparation errors</option>
  </select></label>
  <label>Candidate<select id="choice"></select></label>
  <div class="step">
    <button id="prev" aria-keyshortcuts="ArrowLeft">← Previous</button>
    <button id="next" aria-keyshortcuts="ArrowRight">Next →</button>
  </div>
</nav>
<noscript>Enable JavaScript to browse this local report.</noscript>
<main hidden>
  <div class="identity" aria-live="polite">
    <h2 id="name"></h2><span id="badge"></span>
    <a id="permalink" title="Copy this link to reopen the chassis in this local report">Chassis link</a>
    <span id="info"></span>
    <a id="evidence" target="_blank" rel="noopener">Open JSON evidence</a>
  </div>
  <div class="workspace">
    <section id="viewer" aria-label="Compare the artist model with a fitted stage">
      <div class="settings">
        <label>Fit stage<select id="stage">${stages}</select></label>
        <label>Camera view<select id="camera">${cameras}</select></label>
        <label id="level-control">Detail level<select id="level"><option value="studio">Studio</option><option value="board">Board</option></select></label>
      </div>
      <div class="actions">
        <button id="flip" aria-pressed="false" aria-keyshortcuts="A" aria-controls="zoom">Compare artist &amp; fit <kbd>A</kbd></button>
        <button id="pair" aria-pressed="false" aria-controls="original zoom">Side by side</button>
        <button id="full" aria-pressed="false" aria-controls="zoom">Full sheet</button>
      </div>
      <div id="focus-panel" hidden>
        <output id="focused"></output>
        <button id="reset-focus" aria-controls="original zoom">Whole unit</button>
      </div>
      <div class="canvas">
        <output id="artist-title" hidden></output>
        <output id="shown"></output>
        <a id="original" target="_blank" rel="noopener" hidden><canvas id="artist-crop" role="img" width="${GALLERY_SHEET.cell.width}" height="${GALLERY_SHEET.cell.height}"></canvas></a>
        <a id="zoom" target="_blank" rel="noopener"></a>
      </div>
      <p class="tip">Same camera and scale. Select the image to open the original sheet.</p>
    </section>
    <p id="note" role="status"></p>
    <section class="inspection" aria-label="Inspection findings">
      <div class="numbers"><strong id="fit"></strong><span id="seats"></span><span id="removed"></span></div>
      <section id="stock-findings" aria-label="Stock variant issues" hidden></section>
      <ul id="flags"></ul>
      <div id="measurements">
        <h3 id="alignment-title">Stock mount alignment</h3>
        <p id="units">Depth runs from armor contact to the lip or muzzle along the mount’s forward axis, in model units. For angled plates, the columns describe the plate and the mount label shows any separate bore direction.</p>
        <p id="zoom-help" class="tip" hidden>Zoom to a weapon, then switch stages to compare the same area. Whole unit returns to the current stage’s measurements.</p>
        <div class="scroll" tabindex="0" role="region" aria-label="Weapon measurements">
          <table aria-labelledby="alignment-title" aria-describedby="units">
            <thead><tr><th scope="col">Mount</th><th scope="col">Yaw</th><th scope="col">Pitch</th><th scope="col">Roll</th><th scope="col">Width</th><th scope="col">Height</th><th scope="col" title="Forward distance from the armor contact to the muzzle or lip">Depth</th></tr></thead>
            <tbody id="alignment"></tbody>
          </table>
        </div>
        <p class="tip">Positive yaw turns toward chassis right from the firing direction. Positive pitch points up. Positive roll turns counterclockwise in the local X/Z plane.</p>
      </div>
      <details><summary id="summary"></summary><ul id="issues" tabindex="0"></ul></details>
    </section>
  </div>
</main>
<label class="keys"><input id="shortcuts" type="checkbox" checked> Keyboard shortcuts <kbd>←</kbd><kbd>→</kbd> browse <kbd>A</kbd> compare</label>
<script type="application/json" id="records">${records}</script>
<script>${REVIEW_CONTROLS}</script>
</body>
</html>
`;
}
