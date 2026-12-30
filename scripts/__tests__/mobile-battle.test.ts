import { clearBoardPercent } from '../../e2e/helpers/mobileBattle';

jest.mock('@playwright/test', () => ({ expect: jest.fn() }));

// Give jsdom a full-screen map and visible rectangles in viewport percentages.
// A control covers the left half unless a test gives it a different box.
function measure(controls: string, outside = ''): number {
  document.body.innerHTML = `
    <main data-phone-battle>
      <div data-testid="hex-map-container" data-width="100"></div>
      ${controls}
    </main>
    ${outside}`;
  for (const el of document.querySelectorAll<HTMLElement>('body *')) {
    el.checkVisibility = () => true;
    el.getBoundingClientRect = () =>
      new DOMRect(
        (Number(el.dataset.left ?? 0) * innerWidth) / 100,
        0,
        (Number(el.dataset.width ?? 50) * innerWidth) / 100,
        innerHeight,
      );
  }
  return clearBoardPercent(document.querySelector('main')!);
}

afterEach(() => document.body.replaceChildren());

const record = `
  <section data-battle-panel="unit" data-unit-record="read-only" data-testid="compact-panel">
    <button>Close</button>
    <div><button role="tab">Armor</button><button>Full Names</button></div>
  </section>`;

test('only the read-only record and its contents are exempt', () => {
  expect(measure(record)).toBe(100);
});

test('overlapping controls still cover their union under an open record', () => {
  expect(
    measure(`${record}
      <div data-map-fit-inset="wheel" data-width="25"></div>
      <button data-left="12.5" data-width="25">Fire</button>`),
  ).toBe(62.5);
});

test('counts the two movement groups through nested boxless wrappers and leaves the gap clear', () => {
  const orders = `
    <section data-battle-panel="orders" data-map-label-inset="group" data-testid="compact-panel" data-width="100">
      <div style="display: contents" data-width="0">
        <div style="display: contents" data-width="0">
          <div data-width="12.5"><button data-width="25">Walk</button></div>
          <div data-left="62.5" data-width="25">
            <span>2 MP</span><button data-left="75" data-width="12.5">Hull Down</button>
          </div>
        </div>
      </div>
    </section>`;
  // Count the full Walk target and the whole posture reading, including its cost.
  expect(measure(orders)).toBe(50);
  expect(measure(record + orders)).toBe(50);
});

test('counts the movement warning outside its column, including beneath an open record', () => {
  const orders = `
    <section data-battle-panel="orders" data-map-label-inset="group" data-testid="compact-panel" data-left="75" data-width="25">
      <div style="display: contents; overflow-y: auto" data-width="0">
        <div data-effort-stops data-left="87.5" data-width="12.5">
          <span data-testid="movement-budget-resolver-none" style="position: absolute" data-left="25" data-width="37.5">
            No mode can complete this order.
          </span>
        </div>
        <button data-left="75" data-width="12.5">Evade</button>
      </div>
    </section>`;
  expect(measure(orders)).toBe(37.5);
  expect(measure(record + orders)).toBe(37.5);
  expect(
    measure(
      `<div style="overflow-y: auto" data-left="50" data-width="50">${orders}</div>`,
    ),
  ).toBe(62.5);
});

test('only a real scroll box clips grouped movement controls', () => {
  expect(
    measure(`
      <section data-battle-panel="orders" data-map-label-inset="group" data-testid="compact-panel">
        <div style="display: contents; overflow-y: auto" data-width="0">
          <div style="overflow-y: scroll" data-left="25" data-width="25">
            <button data-width="100">Evade</button>
          </div>
        </div>
      </section>`),
  ).toBe(75);
});

test('ordinary orders still count the drawer but not rows extending past it', () => {
  expect(
    measure(`
      <section data-battle-panel="orders" data-testid="compact-panel" data-width="25">
        <div data-width="37.5"><button data-width="100">Kick</button></div>
      </section>`),
  ).toBe(62.5);
});

test.each([
  ['unmarked inspector', '<section data-battle-panel="unit"></section>'],
  [
    'other record mode',
    '<section data-battle-panel="unit" data-unit-record="edit"></section>',
  ],
  [
    'misplaced marker',
    '<section data-battle-panel="details" data-unit-record="read-only"></section>',
  ],
  [
    'team list',
    '<section data-battle-window="unit" data-battle-panel="team"></section>',
  ],
  ['GM tools', '<section data-battle-panel="orders" data-gm-tools></section>'],
  ['melee orders', '<section data-battle-panel="orders"></section>'],
  [
    'shot strip',
    '<div id="compact-shot-results"><section data-map-label-inset data-layout="edge"></section></div>',
  ],
  [
    'result bar',
    '<div data-testid="compact-round-bar" data-battle-result></div>',
  ],
])('counts %s with and without an open record', (_, controls) => {
  expect(measure(controls)).toBe(50);
  expect(measure(record + controls)).toBe(50);
});

test.each([
  ['flight orders', '<dialog open><div data-air-order></div></dialog>'],
  ['pause', '<div data-pause-window></div>'],
  ['rewind', '<div data-rewind-window></div>'],
])('counts %s outside the board with and without a record', (_, dialog) => {
  expect(measure('', dialog)).toBe(50);
  expect(measure(record, dialog)).toBe(50);
});
