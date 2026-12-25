/**
 * The map has some 23,500 elements. A `:has()` on anything that holds the map
 * is checked again at each change of the map, and can restyle every hex. So
 * does one, in any sheet the page is served, whose last part matches every
 * element.
 */
import { render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import postcss from 'postcss';

import {
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
} from '../../__tests__/addInteractiveCombatCoreUI.smoke.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const SRC = join(process.cwd(), 'src');

const selectors = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  // The customizer's sheets are not on the battle's page.
  .filter((file) => !file.startsWith(join('components', 'customizer')))
  .flatMap((file) => {
    const found: { file: string; selector: string }[] = [];
    postcss
      .parse(readFileSync(join(SRC, file), 'utf8'))
      .walkRules(({ selectors: list }) => {
        for (const selector of list)
          if (selector.includes(':has('))
            found.push({
              file,
              selector: selector
                .replace(/\s+/g, ' ')
                .replace(/:global\(([^()]*)\)/g, '$1'),
            });
      });
    return found;
  });

/** The selector without what stands in brackets of any kind. */
function outline(selector: string): string {
  let text = selector;
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(/\([^()]*\)/g, '');
  }
  return text;
}

/** The selector without any `:has(...)`, whatever that asks. */
function withoutHas(selector: string): string {
  const start = selector.indexOf(':has(');
  if (start < 0) return selector.replace(/:not\(\s*\)/g, '');
  let end = start + ':has('.length;
  for (let depth = 1; depth > 0; end++)
    depth += { '(': 1, ')': -1 }[selector[end]] ?? 0;
  return withoutHas(selector.slice(0, start) + selector.slice(end));
}

/** What a selector asks `:has()` of, as selectors of those elements. */
function askedOf(selector: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of selector) {
    depth += { '(': 1, '[': 1, ')': -1, ']': -1 }[char] ?? 0;
    if (depth === 0 && ' >+~'.includes(char)) parts.push(char, '');
    else parts[parts.length - 1] += char;
  }
  return parts.flatMap((part, index) =>
    part.includes(':has(')
      ? [withoutHas(parts.slice(0, index).join('')) + (withoutHas(part) || '*')]
      : [],
  );
}

it('reads the rules it guards', () => {
  expect(selectors.length).toBeGreaterThan(50);
});

it('finds what a rule asks :has() of', () => {
  expect(
    askedOf(
      '.a > [b="c d"]:has(~ .e > :is(f, g)) .h:not(:has(i)):has(j) :has(k)',
    ),
  ).toEqual(['.a > [b="c d"]', '.a > [b="c d"] .h', '.a > [b="c d"] .h *']);
});

it('asks nothing of the map or of what holds it', () => {
  Object.assign(window, { innerWidth: 1440, innerHeight: 900 });
  const demo = createDemoSession();
  const session = {
    ...demo,
    currentState: { ...demo.currentState, sequencedTurns: true as const },
  };
  render(
    <GameplayLayout
      session={session}
      selectedUnitId="unit-player-1"
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn
      interactiveSession={createInteractiveSessionStub(session)}
    />,
  );
  const holders: Element[] = [];
  for (
    let node: Element | null = screen.getByTestId('hex-grid');
    node;
    node = node.parentElement
  )
    holders.push(node);
  expect(holders.map((node) => node.className)).toContain('battle');
  expect(
    selectors.filter(({ selector }) =>
      askedOf(selector).some((asked) =>
        holders.some((node) => node.matches(asked)),
      ),
    ),
  ).toEqual([]);
});

it('ends no :has() rule in a part that matches any element', () => {
  expect(
    selectors.filter(
      ({ selector }) =>
        /(^|[\s>+~])(\*|:not)$/.test(outline(selector)) &&
        // The row of icon orders: measured, it restyles nothing on the map.
        !selector.startsWith('.systems:has('),
    ),
  ).toEqual([]);
});
