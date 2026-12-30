/**
 * The map has some 23,500 elements. A `:has()` on anything that holds the map
 * is checked again at each change of the map, and can restyle every hex. So
 * does one, in any sheet the page is served, whose last part matches every
 * element, and so does a rule for siblings that ends that way.
 */
import { render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import postcss from 'postcss';

import { boardResult } from '@/components/gameplay/post-battle/battleResultBanner';
import { MatchResult } from '@/components/multiplayer/MatchResult';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
} from '../../__tests__/addInteractiveCombatCoreUI.smoke.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const SRC = join(process.cwd(), 'src');

const allSelectors = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  // The customizer's sheets are not on the battle's page.
  .filter((file) => !file.startsWith(join('components', 'customizer')))
  .flatMap((file) => {
    const found: { file: string; selector: string }[] = [];
    postcss
      .parse(readFileSync(join(SRC, file), 'utf8'))
      .walkRules(({ selectors: list }) => {
        for (const selector of list)
          found.push({
            file,
            selector: selector
              .replace(/\s+/g, ' ')
              .replace(/:global\(([^()]*)\)/g, '$1'),
          });
      });
    return found;
  });
const selectors = allSelectors.filter(({ selector }) =>
  selector.includes(':has('),
);

/** The selector without what stands in brackets of any kind. */
function outline(selector: string): string {
  let text = selector;
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(/\([^()]*\)/g, '');
  }
  return text;
}

/** What a selector says of the element it styles. */
const lastPart = (selector: string) =>
  outline(selector)
    .split(/[\s>+~]+/)
    .at(-1) ?? '';

/** A last part that names nothing, so that it can match any element. */
const ANY_ELEMENT = /^(\*|(::?(?!(is|where)\b)[\w-]+)+)$/;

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
  const guarded = selectors.map(({ selector }) => selector);
  expect(guarded).toContain(
    '.roundWindow:not([data-expanded]):has(.roundBody > [data-battle-result])',
  );
  expect(guarded).toContain(".row .unit:has([aria-pressed='true'])");
  expect(
    guarded.some((s) => s.includes('.panel[') && s.includes(':has(')),
  ).toBe(true);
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
    selectors.filter(({ selector }) =>
      /(^|[\s>+~])(\*|:not)$/.test(outline(selector)),
    ),
  ).toEqual([]);
});

it('ends no rule for siblings in a part that matches any element', () => {
  const siblings = allSelectors.filter(({ selector }) =>
    /[+~]/.test(outline(selector)),
  );
  expect(siblings.length).toBeGreaterThan(5);
  expect(
    siblings.filter(({ selector }) => ANY_ELEMENT.test(lastPart(selector))),
  ).toEqual([]);
});

/**
 * The battle's frame holds the map and changes its attributes with each panel.
 * A rule that starts at such an attribute restyles whatever its last part can
 * match: with `> *` that was every element of the map, 22,495 on a phone. The
 * browser goes by an attribute's name, not its value, so a last part of
 * `[data-testid='...']` restyled the 2,900 elements with a test id and
 * `[role='status']` the 700 with a role.
 */
describe('a changed attribute of the battle frame', () => {
  const startsAt = (attributes: string) =>
    allSelectors.filter(({ selector }) =>
      new RegExp(`^[^ ]*\\[data-(${attributes})\\b`).test(selector),
    );

  it('has rules to guard in the sheets of the battle and its map tools', () => {
    const files = startsAt('panel|shooting').map(({ file }) => file);
    for (const sheet of [
      'BattleRoster',
      'BattleSystems',
      'FinishedBattle',
      'TurnBar',
      'UnitChip',
      'MapTools',
    ])
      expect(files.join()).toContain(`${sheet}.module.css`);
  });

  it('starts no rule that ends in any element', () => {
    expect(
      startsAt('panel|shooting|asking|finished|orbit').filter(({ selector }) =>
        ANY_ELEMENT.test(lastPart(selector)),
      ),
    ).toEqual([]);
  });

  // A battle finishes once; the others change with every panel or shot.
  it('starts no rule for a panel that ends in what many hexes have', () => {
    expect(
      startsAt('panel|shooting|asking').filter(({ selector }) =>
        /^\[(data-testid|role|class|style|aria-label)\b/.test(
          lastPart(selector),
        ),
      ),
    ).toEqual([]);
  });

  // The rules for the result line name these three instead of `> *`.
  it.each([
    [GameSide.Player, GameSide.Player, 'destruction'],
    [GameSide.Opponent, GameSide.Player, 'objective'],
    ['draw', GameSide.Player, 'turn_limit'],
    [GameSide.Player, GameSide.Player, 'concede'],
    [GameSide.Opponent, null, 'destruction'],
  ] as const)(
    'keeps the result on the board when %s wins, seen by %s, %s',
    (winner, side, reason) => {
      const demo = createDemoSession();
      const session = {
        ...demo,
        currentState: { ...demo.currentState, result: { winner, reason } },
      };
      for (const homeGuest of [false, true]) {
        const { container, unmount } = render(
          <MatchResult
            sessionId={session.id}
            result={boardResult(session, side)!}
            homeGuest={homeGuest}
          />,
        );
        const card = container.querySelector('[data-battle-result]');
        expect(card?.children.length).toBe(3);
        expect(card?.querySelectorAll(':scope > :is(h2, p, a)')).toHaveLength(
          3,
        );
        unmount();
      }
    },
  );
});
