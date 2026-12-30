/** One grid places the map, the rails and every panel of the battle, and every
 * panel has one look. */
import fs from 'fs';
import path from 'path';
import postcss, { type Rule } from 'postcss';

const DIR = path.join(process.cwd(), 'src/components/gameplay/compactBattle');

const rules: { file: string; rule: Rule }[] = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.css'))
  .flatMap((file) => {
    const found: { file: string; rule: Rule }[] = [];
    postcss
      .parse(fs.readFileSync(path.join(DIR, file), 'utf8'))
      .walkRules((rule) => void found.push({ file, rule }));
    return found;
  });

/** The rules whose last part is the panel itself, and not something in it. */
const ofPanel = rules.filter(
  ({ file, rule }) =>
    rule.selectors.some((selector) =>
      /(^|[\s>])(?:\[data-battle-window\])?\.(panel|flyout)(\[[^\]]*\]|:[\w-]+(\((?:[^()]|\([^()]*\))*\))?)*$/.test(
        selector.replace(/\s+/g, ' '),
      ),
    ) && file !== 'MoveTools.module.css',
);

const declared = (props: RegExp) =>
  ofPanel.flatMap(({ file, rule }) =>
    rule.nodes.flatMap((node) =>
      node.type === 'decl' && props.test(node.prop)
        ? [`${file} ${rule.selector}: ${node}`]
        : [],
    ),
  );

const declarations = (element: Element, property: string, sheet?: string) =>
  rules.flatMap(({ file, rule }) =>
    rule.nodes.flatMap((node) =>
      (!sheet || file === sheet) &&
      node.type === 'decl' &&
      node.prop === property &&
      rule.selectors.some((selector) => element.matches(selector))
        ? [node.value]
        : [],
    ),
  );

it('switches the icon and its background together when Fire becomes available', () => {
  const controls = document.createElement('div');
  controls.className = 'controls';
  const fire = controls.appendChild(document.createElement('button'));
  const transitions = declarations(fire, 'transition-property');
  expect(transitions).not.toHaveLength(0);
  expect(transitions.join(',')).not.toMatch(/\b(all|color|background)\b/);
});

it('scrolls the pause overview by one action when choosing a network', () => {
  const scroller = document.createElement('div');
  scroller.className = 'recovery';
  scroller.innerHTML = `
    <div data-pause-overview></div>
    <div data-pause-options data-whole-actions>
      <section data-network-recovery><select></select></section>
    </div>`;
  const overview = scroller.firstElementChild!;
  const overviewHeights = () =>
    declarations(overview, 'min-height', 'BattleScroll.module.css');
  expect(overviewHeights()).toEqual(['44px']);
  scroller.lastElementChild!.removeAttribute('data-whole-actions');
  expect(overviewHeights()).toEqual([]);
});

it('uses light rims for open tools and leaves gold to the order and scroll rim', () => {
  const state =
    /aria-(expanded|checked|selected|pressed)='true'|:focus-visible|data-camera-focused='true'/;
  const painted = rules.filter(({ rule }) => state.test(rule.selector));
  expect(
    painted
      .filter(({ rule }) => rule.toString().includes('var(--tactical-primary)'))
      .map(({ file, rule }) => [file, rule.selector]),
  ).toEqual([]);

  // A coloured icon must keep its own colour when the control opens.
  const wrapper = document.createElement('div');
  wrapper.className = 'frame marksOpen';
  wrapper.innerHTML =
    '<button aria-expanded="true"></button><button aria-pressed="true"></button>';
  for (const button of wrapper.children) {
    const rim = painted.filter(
      ({ file, rule }) =>
        file === 'BattleButton.module.css' &&
        rule.selector.includes('.marksOpen') &&
        rule.selectors.some((selector) => button.matches(selector)),
    );
    expect(rim).toHaveLength(1);
    expect(rim[0].rule.toString()).toContain('box-shadow');
    expect(rim[0].rule.toString()).not.toMatch(/\bcolor:/);
  }
});

it('keeps the expanded roster rim but drops inherited keyboard focus after a tap', () => {
  const battle = document.createElement('div');
  battle.className = 'battle';
  battle.innerHTML = `
    <div class="window focus">
      <div data-battle-panel="roster">
        <div class="roster">
          <div data-force-heading><button aria-expanded="true">Allied 1</button></div>
          <button data-force-tone="allied">Atlas</button>
        </div>
      </div>
    </div>`;
  document.body.append(battle);
  try {
    for (const button of battle.querySelectorAll('button')) {
      button.focus();
      expect(button.matches(':focus-visible')).toBe(true);
      battle.dataset.pointer = '';
      expect(declarations(button, 'outline')).toContain('none');
      if (button.hasAttribute('aria-expanded'))
        expect(declarations(button, 'box-shadow')).toContain(
          'var(--selected-rim)',
        );
      delete battle.dataset.pointer;
      expect(declarations(button, 'outline')).not.toContain('none');
      expect(declarations(button, 'outline')).toContain(
        '2px solid var(--tactical-text-strong)',
      );
    }
  } finally {
    battle.remove();
  }
});

it('keeps message actions at least 44px in both directions', () => {
  const sizes = rules
    .filter(
      ({ file, rule }) =>
        file === 'BattleWindow.module.css' &&
        rule.selectors.includes('.action'),
    )
    .flatMap(({ rule }) =>
      rule.nodes.flatMap((node) =>
        node.type === 'decl' && /^min-(width|height)$/.test(node.prop)
          ? [node.toString()]
          : [],
      ),
    );
  expect(sizes).toEqual(
    expect.arrayContaining(['min-width: 44px', 'min-height: 44px']),
  );
  expect(sizes.every((size) => Number.parseInt(size.split(':')[1]) >= 44)).toBe(
    true,
  );
});

it('finds the rules of the panels', () => {
  expect(ofPanel.length).toBeGreaterThan(15);
});

it('places every panel by an area of the frame, not by counted pixels', () => {
  expect(
    declared(/^(top|bottom|left|right|inset|transform|translate)$/),
  ).toEqual([]);
  const placement = declared(/^grid-/).join('\n');
  expect(placement).toContain(
    'grid-area: under-bar / rail-start / foot / rail-end',
  );
  expect(placement).toContain('grid-row-start: under-rails');
  expect(placement).toContain('grid-column: between-start / between-end');
});

it('counts the height of the rails once', () => {
  const counted = rules.flatMap(({ file, rule }) =>
    rule.nodes.flatMap((node) =>
      node.type === 'decl' &&
      node.value.includes('var(--tool-rows)') &&
      node.value.includes('var(--map-step)')
        ? [`${file} ${node.prop}`]
        : [],
    ),
  );
  expect(counted).toEqual(['CompactBattle.module.css --rail-height']);
});

it('keeps live shot review beside phone Details, including a small correction', () => {
  const frame = document.createElement('div');
  frame.className = 'battle';
  frame.dataset.phoneBattle = 'true';
  frame.dataset.correcting = 'true';
  frame.innerHTML = `
    <div class="controls">
      <div class="corner"><button class="review"></button><div class="advance"></div></div>
    </div>
    <div class="panel" data-battle-panel="details"></div>`;
  const panel = frame.querySelector('.panel')!;
  const reservesRail = () =>
    ofPanel.some(
      ({ rule }) =>
        rule.parent?.type === 'atrule' &&
        rule.parent.params.includes('orientation: portrait') &&
        rule.selectors.some((selector) => panel.matches(selector)) &&
        rule.nodes.some(
          (node) =>
            node.type === 'decl' &&
            node.prop === 'grid-column-end' &&
            node.value === 'between-end',
        ),
    );
  expect(reservesRail()).toBe(false);
  frame.dataset.hasShots = 'true';
  expect(reservesRail()).toBe(true);
  panel.innerHTML = '<div data-gm-number></div>';
  expect(reservesRail()).toBe(false);
  panel.replaceChildren();
  const hidden = rules.flatMap(({ rule }) =>
    rule.selector.includes('[data-correcting]') &&
    rule.nodes.some(
      (node) =>
        node.type === 'decl' &&
        node.prop === 'visibility' &&
        node.value === 'hidden',
    )
      ? rule.selectors
      : [],
  );
  expect(frame.querySelector('.review')!.closest(hidden.join(','))).toBeNull();
  expect(
    frame.querySelector('.advance')!.closest(hidden.join(',')),
  ).not.toBeNull();
  frame.dataset.finished = 'true';
  expect(reservesRail()).toBe(false);
});

it('folds the equipment menu and weapon controls during an aircraft order', () => {
  const frame = document.createElement('div');
  frame.className = 'battle';
  frame.innerHTML = `
    <div class="controls">
      <div data-testid="compact-unit-controls"></div>
      <div data-battle-panel="equipment"></div>
      <div data-battle-panel="messages"></div>
      <div data-testid="attack-intent-composer">
        <span role="alert"></span>
        <div data-wheel-side="enemies"></div>
        <div><div data-testid="shot-total"></div></div>
      </div>
    </div>`;
  const selectors = rules.flatMap(({ rule }) =>
    rule.parent?.type === 'root' &&
    rule.selector.includes('[data-air-order-open]') &&
    rule.nodes.some(
      (node) =>
        node.type === 'decl' &&
        node.prop === 'visibility' &&
        node.value === 'hidden',
    )
      ? rule.selectors
      : [],
  );
  const hidden = () =>
    Array.from(frame.querySelectorAll('*')).filter((node) =>
      selectors.some((selector) => node.matches(selector)),
    );
  frame.dataset.airOrderOpen = 'true';
  expect(hidden()).toEqual([
    frame.querySelector('[data-battle-panel="equipment"]'),
    frame.querySelector('[data-wheel-side]'),
    frame.querySelector('[data-testid="shot-total"]'),
  ]);
  delete frame.dataset.airOrderOpen;
  expect(hidden()).toEqual([]);
});

it('joins the round bar to the phone equipment panel only while the menu is visibly open', () => {
  const frame = document.createElement('div');
  frame.className = 'battle';
  frame.dataset.phoneBattle = 'true';
  frame.dataset.panel = 'equipment';
  frame.innerHTML = `
    <div class="roundWindow">
      <div class="menuTrigger"><button aria-expanded="true"></button></div>
    </div>`;
  const bar = frame.querySelector('.roundWindow')!;
  const joined = () =>
    rules.some(
      ({ rule }) =>
        rule.selector.includes('.roundWindow') &&
        rule.nodes.some(
          (node) =>
            node.type === 'decl' &&
            node.prop === 'border-bottom-left-radius' &&
            node.value === '0',
        ) &&
        rule.selectors.some((selector) => bar.matches(selector)),
    );
  expect(joined()).toBe(true);
  frame.dataset.airOrderOpen = 'true';
  frame.querySelector('button')!.setAttribute('aria-expanded', 'false');
  expect(joined()).toBe(false);
});

it('gives every panel the glass of the buttons', () => {
  // A panel can neither repaint nor strip away the shared frame.
  expect(declared(/^composes/)).toEqual([]);
  expect(
    rules
      .filter(({ rule }) => rule.selector === '.window')
      .map(({ rule }) => rule.toString())
      .join(),
  ).toContain("composes: frame glass focus from './BattleButton.module.css'");
  expect(
    declared(/^(background|border-radius|box-shadow|backdrop-filter)/),
  ).toEqual([]);
});
