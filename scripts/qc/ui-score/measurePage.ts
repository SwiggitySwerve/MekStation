/**
 * The measured half of the UI score (src/components/ui/UI-SCORE.md). Runs
 * inside the page, so it uses nothing from outside its own body.
 */
export interface IUiFault {
  readonly check: string;
  readonly aspect: string;
  readonly found: string;
}

export function measurePage(): IUiFault[] {
  const faults: IUiFault[] = [];
  // The condition of src/components/ui/controlSize.ts.
  const touch = !matchMedia('(min-width: 768px) and (pointer: fine)').matches;
  const main = document.querySelector('main') ?? document.body;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext('2d', { willReadFrequently: true });

  const text = (el: Element) =>
    ((el as HTMLElement).innerText ?? el.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const add = (check: string, aspect: string, found: string) =>
    faults.push({ check, aspect, found: found.slice(0, 160) });
  const visible = (el: Element) => {
    const box = el.getBoundingClientRect();
    return (
      box.width > 2 &&
      box.height > 2 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  };
  // Any CSS colour, oklch included, as [red, green, blue, alpha 0-1].
  const colours = new Map<string, number[]>();
  const rgba = (css: string): number[] => {
    const known = colours.get(css);
    if (known) return known;
    let value = [0, 0, 0, 0];
    if (pen) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      value = [r, g, b, a / 255];
    }
    colours.set(css, value);
    return value;
  };
  const over = (top: number[], below: number[]) =>
    [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3]));
  const backdrop = (el: Element | null): number[] => {
    if (!el) return [255, 255, 255];
    const own = rgba(getComputedStyle(el).backgroundColor);
    return own[3] >= 0.99
      ? own.slice(0, 3)
      : over(own, backdrop(el.parentElement));
  };
  const light = (c: number[]) => {
    const [r, g, b] = c.map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (el: Element) => {
    const below = backdrop(el);
    const a = light(over(rgba(getComputedStyle(el).color), below));
    const b = light(below);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };

  const open = [...document.querySelectorAll('[role="dialog"]')].filter(
    visible,
  );
  const scope = open.at(-1) ?? main;
  const inList = (el: Element) =>
    !!el.closest('li, tr, [role="row"], [role="listitem"], [role="option"]');
  // Tabs, radios, list rows, map tools and page numbers are not word buttons.
  const buttons = [...scope.querySelectorAll('button, a[class*="rounded"]')]
    .filter(visible)
    .filter(
      (el) =>
        text(el).length > 0 &&
        !el.querySelector('p, h2, h3') &&
        !el.closest(
          'nav, [role="tablist"], [role="radiogroup"], [data-testid="hex-map-container"]',
        ) &&
        !el.matches('[role], [aria-expanded], [aria-pressed]'),
    )
    .map((el) => {
      const style = getComputedStyle(el);
      const fill = rgba(style.backgroundColor);
      const [r, g, b, a] = fill;
      const filled = a > 0.8 && Math.max(r, g, b) - Math.min(r, g, b) > 90;
      const ink = rgba(style.color);
      const off =
        el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true';
      const bordered =
        parseFloat(style.borderTopWidth) > 0 &&
        rgba(style.borderTopColor)[3] > 0.05;
      return {
        el,
        style,
        off,
        box: el.getBoundingClientRect(),
        framed: a > 0.05 || bordered,
        // A strong text colour, such as the red of a danger button.
        tinted:
          Math.max(ink[0], ink[1], ink[2]) - Math.min(ink[0], ink[1], ink[2]) >
          90,
        yellow: filled && r > 180 && g > 120 && b < 120,
        red: filled && r > 150 && g < 100 && b < 110,
        look: [
          fill,
          rgba(style.color),
          bordered ? rgba(style.borderTopColor) : 0,
        ]
          .flat()
          .map((v) => Math.round(v / 12))
          .join(),
      };
    });
  const names = (list: readonly { el: Element }[]) =>
    list.map(({ el }) => `"${text(el).slice(0, 24)}"`).join(', ');

  const primaries = buttons.filter((b) => b.yellow && !b.off && !inList(b.el));
  if (primaries.length > 1)
    add('one primary', 'Hierarchy', `${primaries.length}: ${names(primaries)}`);

  const reds = buttons.filter((b) => b.red);
  if (reds.length && scope === main)
    add('no filled red outside a dialog', 'Controls', names(reds));

  const offLooks = new Set(buttons.filter((b) => b.off).map((b) => b.look));
  const alike = buttons.filter((b) => !b.off && offLooks.has(b.look));
  if (alike.length) add('enabled looks disabled', 'Controls', names(alike));
  const faint = buttons.filter(
    (b) =>
      !b.off &&
      b.framed &&
      !b.yellow &&
      !b.red &&
      !b.tinted &&
      contrast(b.el) < 9,
  );
  if (faint.length)
    add('enabled button in dimmed text', 'Controls', names(faint));

  const framed = buttons.filter((b) => b.framed && !inList(b.el));
  const low = touch ? 43.5 : 27.5;
  const high = touch ? 52.5 : 36.5;
  const sized = framed.filter(
    ({ box }) => box.height < low || box.height > high,
  );
  if (sized.length)
    add(
      'button height',
      'Consistency',
      `not ${touch ? '44-52' : '28-36'} px: ` +
        sized
          .map(
            (b) => `"${text(b.el).slice(0, 20)}" ${Math.round(b.box.height)}`,
          )
          .join(', '),
    );
  for (const [what, read] of [
    ['radius', (s: CSSStyleDeclaration) => s.borderTopLeftRadius],
    ['text size', (s: CSSStyleDeclaration) => s.fontSize],
  ] as const) {
    const kinds = [...new Set(framed.map((b) => read(b.style)))];
    if (kinds.length > 1)
      add(`button ${what}`, 'Consistency', kinds.join(', '));
  }
  for (const a of framed)
    for (const b of framed) {
      const gap = b.box.left - a.box.right;
      if (
        a.el.parentElement === b.el.parentElement &&
        Math.abs(a.box.top - b.box.top) < 4 &&
        gap >= 0 &&
        gap < 7.5
      )
        add('8 px between buttons', 'Layout', `${names([a, b])}: ${gap} px`);
    }

  // A full-screen map has its title for screen readers only, and so has the
  // customizer: the unit's name in the header tab is what you see.
  const board = !!document.querySelector(
    '[data-testid="hex-map-container"], [data-unit-tab-name]',
  );
  const titles = [...main.querySelectorAll('h1')].filter((el) =>
    board ? el.checkVisibility() : visible(el),
  );
  if (titles.length !== 1)
    add('one page title', 'Hierarchy', `${titles.length} h1`);

  // Short texts that stand on their own: badges, headings, values, labels.
  const seen = new Map<string, Element[]>();
  const sizes = new Set<string>();
  const reported = new Set<string>();
  const once = (check: string, aspect: string, found: string) => {
    if (reported.has(check + found)) return;
    reported.add(check + found);
    add(check, aspect, found);
  };
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim();
    const el = node.parentElement;
    if (!words || !el || !visible(el) || el.closest('svg, script, style, code'))
      continue;
    const style = getComputedStyle(el);
    sizes.add(style.fontSize);
    const control = el.closest('button, a, input, select, [role="tab"]');
    const lone = text(el) === words && words.length <= 32;
    if (lone && /[a-z]{3}/i.test(words) && !control && !inList(el))
      seen.set(words.toLowerCase(), [
        ...(seen.get(words.toLowerCase()) ?? []),
        el,
      ]);
    if (
      /\b(?=[0-9a-f-]*\d)[0-9a-f]{8}(?:-[0-9a-f-]+)?\b|\b[a-z]+(?:_\w+)+\b|\b(?:undefined|NaN|\[object)/.test(
        words,
      )
    )
      once('raw id or code word', 'Content', `"${words}"`);
    const disabled = !!el.closest(':disabled, [aria-disabled="true"]');
    const big =
      parseFloat(style.fontSize) >= 24 ||
      (parseFloat(style.fontSize) >= 18.6 && Number(style.fontWeight) >= 700);
    const ratio = contrast(el);
    if (!disabled && ratio < (big ? 3 : 4.5))
      once('contrast', 'Accessible', `"${words}" ${ratio.toFixed(1)}:1`);
    const label = el.closest('button, h1, h2, h3, [role="tab"], label');
    const small =
      'a an the and or but nor for so yet of in on at to by as up via from with into over per vs'.split(
        ' ',
      );
    const lower = words
      .split(' ')
      .find((w, i) => /^[a-z]{2,}$/.test(w) && (i === 0 || !small.includes(w)));
    if (
      lower &&
      label &&
      text(label) === words &&
      words.length <= 32 &&
      style.textTransform === 'none' &&
      !/[.:?!,]/.test(words)
    )
      once('label in Title Case', 'Type', `"${words}"`);
  }
  // The same state on two things of a kind (two seats, both Ready) is no
  // double: the parts that hold the words are built alike.
  const twoOfAKind = (a: Element, b: Element) => {
    let one = a;
    while (one.parentElement && !one.parentElement.contains(b))
      one = one.parentElement;
    const two = [...(one.parentElement?.children ?? [])].find((el) =>
      el.contains(b),
    );
    return !!two && one !== a && two !== b && one.className === two.className;
  };
  for (const [words, els] of seen)
    if (els.slice(1).some((el) => !twoOfAKind(els[0], el)))
      add('said twice', 'Content', `"${words}" ${els.length} times`);
  if (sizes.size > 6)
    add('type sizes', 'Type', `${sizes.size}: ${[...sizes].join(', ')}`);

  const wide = document.documentElement.scrollWidth - innerWidth;
  if (wide > 0) add('sideways scroll', 'Responsive', `${wide} px`);
  for (const el of scope.querySelectorAll(
    'button, h1, h2, h3, label, [role="tab"]',
  ))
    if (
      visible(el) &&
      el.scrollWidth > el.clientWidth + 1 &&
      getComputedStyle(el).overflowX !== 'visible'
    )
      once('cut off label', 'Responsive', `"${text(el).slice(0, 40)}"`);

  // A box: a border on two sides or more, or its own background.
  const boxed = (el: Element) => {
    const s = getComputedStyle(el);
    const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).filter(
      (side) =>
        parseFloat(s[`border${side}Width`]) > 0 &&
        rgba(s[`border${side}Color`])[3] > 0.05,
    );
    return sides.length >= 2;
  };
  let deepest = 0;
  let where = '';
  for (const { el } of [
    ...scope.querySelectorAll('p, span, dd, dt, h2, h3, label'),
  ]
    .filter(visible)
    .map((el) => ({ el }))) {
    let depth = 0;
    for (let e: Element | null = el; e && e !== scope; e = e.parentElement)
      if (boxed(e)) depth++;
    if (depth > deepest) [deepest, where] = [depth, text(el).slice(0, 40)];
  }
  if (deepest > 2)
    add('boxes in boxes', 'Grouping', `${deepest} deep at "${where}"`);

  for (const { el, off } of buttons)
    if (off && !inList(el)) {
      // A switched-off group gives its reason once, on the fieldset.
      const reason = [el, el.closest('fieldset:disabled')]
        .map((e) => e?.getAttribute('aria-describedby') ?? '')
        .join(' ')
        .split(' ')
        .map((id) => id && document.getElementById(id))
        .some((r) => r && visible(r) && text(r));
      if (!reason)
        add('disabled without a reason', 'Controls', names([{ el }]));
    }
  return faults;
}
