import { flushSync } from 'react-dom';

/** A rectangle in px, relative to the map viewport's top-left corner. */
export interface ViewportFrame {
  /** An open panel may conceal a miniature. Fixed rails only displace labels. */
  readonly window?: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Marks a map overlay the default camera frames the units clear of (the
 * control row, the shortcut hint). The fit measures marked elements when
 * it runs, so their size and corner follow the layout at every breakpoint.
 */
const FIT_INSET_SELECTOR = '[data-map-fit-inset]';
const LABEL_INSET_SELECTOR = '[data-map-label-inset], [data-battle-panel]';
const MELEE_FRAME_SELECTOR = ':scope > [data-melee-frame]';
/** Only the tabbed reading view may cover pieces without moving either
 * the panel or the camera. Contacts and order controls share its window. */
export const READ_ONLY_UNIT_RECORD =
  '[data-battle-panel="unit"][data-unit-record="read-only"]';

function intersectsViewport(box: ViewportFrame, width: number, height: number) {
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.x < width &&
    box.x + box.width > 0 &&
    box.y < height &&
    box.y + box.height > 0
  );
}

/**
 * The part of a `width` x `height` viewport the map's overlays leave
 * clear. Each overlay that reaches into the viewport is cut off with a
 * strip along one edge, the edge whose strip costs the least area (a
 * full-width row hugs the top or bottom, a column the left or right).
 * Null when the strips leave no area.
 */
export function insetFitViewport(
  viewport: { readonly width: number; readonly height: number },
  overlays: readonly ViewportFrame[],
): ViewportFrame | null {
  const { width, height } = viewport;
  let top = 0;
  let bottom = 0;
  let left = 0;
  let right = 0;
  for (const o of overlays) {
    if (!intersectsViewport(o, width, height)) continue;
    const strips = [
      { edge: 'top', area: (o.y + o.height) * width },
      { edge: 'bottom', area: (height - o.y) * width },
      { edge: 'left', area: (o.x + o.width) * height },
      { edge: 'right', area: (width - o.x) * height },
    ] as const;
    // On equal areas the earlier edge wins: top, bottom, left, right.
    const cheapest = strips.reduce((a, b) => (b.area < a.area ? b : a));
    if (cheapest.edge === 'top') top = Math.max(top, o.y + o.height);
    else if (cheapest.edge === 'bottom')
      bottom = Math.max(bottom, height - o.y);
    else if (cheapest.edge === 'left') left = Math.max(left, o.x + o.width);
    else right = Math.max(right, width - o.x);
  }
  const frame = {
    x: left,
    y: top,
    width: width - left - right,
    height: height - top - bottom,
  };
  return frame.width > 0 && frame.height > 0 ? frame : null;
}

/** An order grid leaves transparent space between its independently painted
 * controls. Follow display:contents wrappers down to actual grid items. */
function controlParts(group: Element): Element[] {
  return Array.from(group.children).flatMap((child) =>
    getComputedStyle(child).display === 'contents'
      ? controlParts(child)
      : [child],
  );
}

function insetElements(element: Element, kind: 'fit' | 'label'): Element[] {
  return element.getAttribute(`data-map-${kind}-inset`) === 'group'
    ? controlParts(element)
    : [element];
}

function relativeFrame(
  element: Element,
  viewport: { readonly left: number; readonly top: number },
): ViewportFrame {
  const r = element.getBoundingClientRect();
  return {
    x: r.left - viewport.left,
    y: r.top - viewport.top,
    width: r.width,
    height: r.height,
  };
}

/** The round menu and unit panels are siblings of the map at every size.
 * Displace labels around them without moving the player's camera. */
export function battleOverlayScope(root: Element): Element {
  return root.closest('[data-battle-root]') ?? root;
}

function labelOverlays(root: Element) {
  const scope = battleOverlayScope(root);
  return scope.querySelectorAll(LABEL_INSET_SELECTOR);
}

export function measureLabelInsets(
  root: Element,
  viewport: { readonly left: number; readonly top: number },
  controls: readonly ViewportFrame[],
): readonly ViewportFrame[] {
  const overlays = Array.from(labelOverlays(root))
    .flatMap((el) => insetElements(el, 'label'))
    .filter(
      (el) =>
        !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
    );
  if (!overlays.length) return controls;
  const frames = [...controls];
  for (const el of overlays) {
    const frame = relativeFrame(el, viewport);
    if (!el.hasAttribute('data-battle-panel')) {
      frames.push(frame);
      continue;
    }
    // An order panel can already be part of the camera fit. Keep just
    // one copy of its rectangle and identify it for the name layout.
    const index = frames.findIndex((r) => sameBounds(r, frame));
    frames[index < 0 ? frames.length : index] = { ...frame, window: true };
  }
  return frames;
}

function finishedDetails(root: Element) {
  return root
    .closest('[data-battle-root][data-finished][data-panel="details"]')
    ?.querySelector(':scope > [data-battle-panel="details"]');
}

/** Keep the focused and finished camera clear of other unit inspectors. */
function unitInspector(root: Element) {
  const panel = root
    .closest(
      '[data-battle-root]:is([data-map-focus-inset], [data-finished][data-panel="unit"])',
    )
    ?.querySelector(':scope > [data-battle-panel="unit"]');
  return panel?.matches(READ_ONLY_UNIT_RECORD) ? null : panel;
}

/** Game Master, melee and flight orders must leave the units visible on every screen.
 * Only the phone's calculation drawer replaces the aiming column. */
function mapOrderPanel(root: Element) {
  const battle = root.closest('[data-battle-root]');
  // Strafe opens in the document's top layer, outside the board's panel.
  if (battle?.hasAttribute('data-air-order-open')) {
    const strafe = battle.ownerDocument.querySelector(
      'dialog[open][data-testid="strafe-dialog"]',
    );
    if (strafe) return strafe;
  }
  switch (battle?.getAttribute('data-panel')) {
    case 'log':
      return battle.hasAttribute('data-finished')
        ? battle.querySelector('[data-layout="edge"][data-map-label-inset]')
        : null;
    case 'details':
      return battle.hasAttribute('data-finished')
        ? null
        : battle.querySelector(
            ':scope > [data-battle-panel="details"]:has([data-testid="networked-surface-side"])',
          );
    case 'volley':
      return battle.hasAttribute('data-phone-battle')
        ? battle.querySelector(':scope > [data-battle-panel="volley"]')
        : null;
    case 'orders':
      // The melee frame is already reserved even when the list is closed.
      if (battle.querySelector(MELEE_FRAME_SELECTOR)) return null;
      return battle.querySelector(
        ':scope > [data-battle-panel="orders"]:is([data-gm-tools],:has([data-testid="physical-attack-panel"], [data-testid="flight-orders"]))',
      );
    default:
      return null;
  }
}

function playerDetails(root: Element) {
  const panel = finishedDetails(root);
  if (!panel) return null;
  const role =
    panel.querySelector<HTMLElement>('[data-viewer-role]')?.dataset.viewerRole;
  return role === 'host-gm' || role === 'guest-player' ? panel : null;
}

interface IFitViewport {
  readonly left: number;
  readonly top: number;
  readonly width?: number;
  readonly height?: number;
}

/** A concession can replace the live order controls with floating Details.
 * Fit around the sheet when it covers the field. A dock outside the map
 * takes no space. Include the result when a phone turns with Details open. */
export function measureFitFrame(
  root: ParentNode,
  viewport: IFitViewport,
): {
  insets: ViewportFrame[];
  refitDetails: boolean;
  controls?: ViewportFrame[];
} {
  const { width = 0, height = 0 } = viewport;
  const details = root instanceof Element && playerDetails(root);
  const finished =
    root instanceof Element
      ? root.closest('[data-battle-root][data-finished]')
      : null;
  const open = finished?.getAttribute('data-panel');
  const inspector = root instanceof Element && unitInspector(root);
  // A read-only overlay keeps the same result and roster space as the
  // closed board, including on a phone rotated while reading the record.
  const reading = open === 'unit' && !inspector;
  const includeResult =
    finished &&
    (!open || open === 'details' || reading) &&
    (height > width ||
      (details && details.parentElement?.dataset.battleRoot === 'compact'));
  const selector = includeResult
    ? `${FIT_INSET_SELECTOR}, [data-battle-result]`
    : FIT_INSET_SELECTOR;
  const insets = Array.from(root.querySelectorAll(selector))
    .flatMap((el) => insetElements(el, 'fit'))
    .map((el) => {
      const frame = relativeFrame(el, viewport);
      // On phones the two forces unfold below
      // the result. Frame the models clear of both touch rows from the start
      // so opening Turn Order cannot move the map or cover a wreck.
      return !details &&
        open !== 'log' &&
        !(open === 'unit' && inspector) &&
        height > 0 &&
        ((height < 400 && width > height) ||
          (width <= 480 && height > width)) &&
        frame.height > 0 &&
        el.hasAttribute('data-map-fit-inset') &&
        el.hasAttribute('data-battle-result')
        ? { ...frame, height: frame.height + 2 * (44 + 1) }
        : frame;
    });
  const melee =
    root instanceof Element &&
    battleOverlayScope(root).querySelector(MELEE_FRAME_SELECTOR);
  const panel =
    details || inspector || (root instanceof Element && mapOrderPanel(root));
  let controls: ViewportFrame[] | undefined;
  if (!panel && melee) {
    const frame = relativeFrame(melee, viewport);
    if (intersectsViewport(frame, width, height)) insets.push(frame);
  }
  if (panel) {
    const reserved = panel.querySelector('[data-gm-frame]');
    if (reserved) controls = [...insets, relativeFrame(panel, viewport)];
    const frame = relativeFrame(reserved ?? panel, viewport);
    // A portaled dialog is outside the label overlay scan.
    const sheet = panel.matches('dialog') ? { ...frame, window: true } : frame;
    if (intersectsViewport(sheet, width, height)) {
      // On a landscape board, reserve the outward pair when the hosted
      // editor opens. Stepping and switching rows must not move the map.
      const adjust =
        width > height && panel.querySelector('[data-correction-form]');
      insets.push(
        adjust ? { ...sheet, width: sheet.width + 8 + 2 * 44 } : sheet,
      );
    }
  }
  // Reserve the roster before opening it. Raised tabletop pieces extend
  // above their hex centres. Only the camera needs this space while folded.
  const battle =
    root instanceof Element &&
    width > 0 &&
    width <= 480 &&
    height >= 540 &&
    root.closest(
      '[data-battle-root]:not([data-finished], [data-panel="volley"])',
    );
  const narrow = width < 360;
  const longList = battle && battle.hasAttribute('data-long-turn-list');
  // On the narrowest firing board the wheel already takes the lower half.
  // Let the closed turn list give its space to the shooter and targets.
  // The open list still displaces labels without changing the camera.
  const aimingAboveWheel =
    narrow && battle && root.querySelector('[data-map-fit-inset="wheel"]');
  if (
    battle &&
    !aimingAboveWheel &&
    (longList || (narrow && battle.hasAttribute('data-shooting')))
  ) {
    const listWidth = narrow ? 192 : 272;
    const listHeight = narrow ? 164 : Math.min(height * 0.29, 208);
    const bar =
      narrow &&
      longList &&
      battle.querySelector('[data-battle-window="round"]');
    const moveHeight =
      bar &&
      parseFloat(
        getComputedStyle(bar).getPropertyValue('--move-roster-height'),
      );
    return {
      insets: [
        ...insets,
        {
          x: (width - listWidth) / 2,
          y: narrow ? 48 : 52,
          width: listWidth,
          // The fit already clears a hex radius. A small movement board
          // needs eight more pixels for the model above the base.
          height: moveHeight
            ? moveHeight + 8
            : listHeight + (longList ? 24 : 0),
        },
      ],
      controls: controls ?? insets,
      refitDetails: !!panel,
    };
  }
  return { insets, refitDetails: !!panel, ...(controls && { controls }) };
}

export function measureFitInsets(
  root: ParentNode | null | undefined,
  viewport: IFitViewport,
): ViewportFrame[] {
  return root ? measureFitFrame(root, viewport).insets : [];
}

/** A hosted order can grow without a viewport resize. Watch the edge
 * controls, including the layer row when it is restored. The camera's
 * moving SVG is a sibling, so its subtree never triggers the observer.
 */
export function observeFitInsets(
  root: Element,
  measure: () => void,
): () => void {
  // Ignore notifications queued by a previous set of controls. Replacing
  // the edge strip can leave one last resize callback awaiting delivery.
  let active = true;
  // The browser reports a change just before it paints. Drawing at once
  // keeps the old camera out of that frame.
  const measureAndDraw = () => flushSync(measure);
  const sizes =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (active) measureAndDraw();
        })
      : null;
  const refresh = (update: () => void) => {
    if (!active) return;
    sizes?.disconnect();
    children?.disconnect();
    children?.observe(root, { childList: true });
    const battle = root.closest('[data-battle-root]');
    if (battle) {
      children?.observe(battle, {
        childList: true,
        attributeFilter: [
          'data-battle-root',
          'data-finished',
          'data-phone-battle',
          'data-shooting',
          'data-air-order-open',
          'data-map-focus-inset',
          'data-panel',
        ],
      });
      const melee = battle.querySelector(MELEE_FRAME_SELECTOR);
      if (melee) sizes?.observe(melee);
    }
    const details =
      finishedDetails(root) ?? unitInspector(root) ?? mapOrderPanel(root);
    if (details) sizes?.observe(details);
    for (const overlay of labelOverlays(root)) {
      const group = overlay.getAttribute('data-map-label-inset') === 'group';
      sizes?.observe(overlay);
      if (group) for (const part of controlParts(overlay)) sizes?.observe(part);
      // A notice can be replaced, or the minimap moved at the same size.
      children?.observe(overlay, {
        childList: group,
        attributeFilter: ['aria-hidden', 'style', 'data-unit-record'],
      });
    }
    for (const element of root.querySelectorAll(FIT_INSET_SELECTOR)) {
      sizes?.observe(element);
      if (element.getAttribute('data-map-fit-inset') === 'group') {
        for (const part of controlParts(element)) sizes?.observe(part);
        children?.observe(element, { childList: true, subtree: true });
      }
    }
    update();
  };
  const children =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => refresh(measureAndDraw))
      : null;
  // The caller is an effect, which React already draws before the paint.
  refresh(measure);
  return () => {
    active = false;
    children?.disconnect();
    sizes?.disconnect();
  };
}

function sameBounds(a: ViewportFrame, b: ViewportFrame): boolean {
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}

/** Reuse the published controls when a resize notification changes nothing. */
export function sameFitInsets(
  previous: readonly ViewportFrame[] | undefined,
  next: readonly ViewportFrame[],
): boolean {
  return (
    previous?.length === next.length &&
    previous.every(
      (r, i) => r.window === next[i].window && sameBounds(r, next[i]),
    )
  );
}
