/** @spec src/components/ui/UI-SCORE.md — guest actions work without the app shell. */
import type { ServerResponse } from 'node:http';

import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';

import {
  writeBookmarkChoice,
  writeEntryPage,
  writeRefusal,
  writeWayIn,
} from '../homeDoorPages';

function show(write: (res: ServerResponse) => void): number {
  const writeHead = jest.fn();
  const end = jest.fn();
  write({ writeHead, end } as unknown as ServerResponse);
  document.documentElement.innerHTML = end.mock.calls[0][0];
  expect(document.querySelector('script, link')).toBeNull();
  return writeHead.mock.calls[0][0];
}

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

function expectPrimary(action: Element): void {
  const style = getComputedStyle(action);
  expect(style.minHeight).toBe('44px');
  expect(style.display).toBe('flex');
  expect(style.backgroundColor).toBe('rgb(251, 191, 36)');
  expect(style.color).toBe('rgb(7, 18, 28)');
}

function expectIncomplete(form: HTMLFormElement): void {
  const submit = form.querySelector('button:not([formaction])')!;
  expect(form.checkValidity()).toBe(false);
  expect(submit).toBeEnabled();
  expect(getComputedStyle(submit).backgroundColor).toBe('rgba(0, 0, 0, 0)');
}

it('gives the code form a touch-sized primary action without changing submission', () => {
  show((res) => writeEntryPage(res, 200, '', 'ABCD1234'));
  const form = document.querySelector('form')!;
  expect(form.method).toBe('post');
  expect(form.getAttribute('action')).toBe('/door');
  expect(new FormData(form).get('code')).toBe('ABCD1234');
  expect(form.querySelector('[autofocus]')).toBe(
    form.elements.namedItem('name'),
  );
  expect(form.querySelector('#name')).toHaveAccessibleDescription(
    'Enter your name to join.',
  );
  const submit = form.querySelector('button[type="submit"]')!;
  expectIncomplete(form);
  form.querySelector('input[name="name"]')!.setAttribute('value', 'Robin');
  expect(form.checkValidity()).toBe(true);
  expectPrimary(submit);
});

it('explains how to return before asking for the code and name', () => {
  show((res) => writeEntryPage(res, 200));
  expect(document.querySelector('main')!.textContent).toMatch(
    /browser you joined with[\s\S]+Code[\s\S]+Your Name/,
  );
  expect(document.querySelectorAll('input:required')).toHaveLength(2);
  const form = document.querySelector('form')!;
  expectIncomplete(form);
  form.querySelector<HTMLInputElement>('#name')!.value = 'Robin';
  expectIncomplete(form);
  expect(document.querySelector('[autofocus]')).toBe(
    document.querySelector('#code'),
  );
  expect(document.querySelector('#code')).toHaveAccessibleDescription(
    /Home Network/,
  );
  expect(document.querySelector('#code')).toHaveAttribute(
    'placeholder',
    'XXXX XXXX',
  );
});

const confirmed = '/multiplayer/lobby/ABC234?game=current';

it('helps a guest check a bookmark before going ahead', () => {
  show(writeRefusal);
  expect(document.body.textContent).toContain('browser you joined with');
  expect(document.body.textContent).toMatch(/your seat[\s\S]+Home Network/);
  expect(document.querySelector('a')?.textContent).toBe('Join a Game');
  expect(show((res) => writeBookmarkChoice(res, confirmed))).toBe(409);
  expect(document.querySelector('h1')?.textContent).toBe('Check the Battle');
  expect(document.querySelector('meta[http-equiv="refresh"], form')).toBeNull();
  expect(document.querySelectorAll('a')).toHaveLength(1);
  expect(document.body.textContent).toMatch(/different battle[\s\S]+new link/);
  expect(document.querySelector('a')?.previousElementSibling).toHaveTextContent(
    /only if the host confirms/i,
  );
  expect(document.querySelector('a')?.textContent).toBe(
    'Open the Current Game',
  );
});

it.each([
  [
    'bookmark choice',
    (res: ServerResponse) => writeBookmarkChoice(res, confirmed),
    confirmed,
  ],
  ['refusal', writeRefusal, '/'],
  ['welcome', writeWayIn, '/'],
] as const)(
  'makes the %s link a primary action and keeps its destination',
  (_, write, href) => {
    show(write);
    const link = document.querySelector('a')!;
    expect(link.getAttribute('href')).toBe(href);
    expectPrimary(link);
  },
);

it.each([undefined, confirmed])(
  'uses the same welcome destination for the refresh and the link (%s)',
  (page) => {
    show((res) => writeWayIn(res, page));
    const target = page ?? '/';
    expect(
      document
        .querySelector('meta[http-equiv="refresh"]')
        ?.getAttribute('content'),
    ).toBe('0;url=' + target);
    expect(document.querySelector('a')?.getAttribute('href')).toBe(target);
  },
);

it('puts a rejected code beside its correction and preserves the selected game', () => {
  show((res) => writeEntryPage(res, 401, 'That code is not right.', '', 'a'));
  const alert = document.querySelector('[role="alert"]')!;
  const code = document.querySelector('#code')!;
  expect(code.nextElementSibling).toBe(alert);
  expect(alert.nextElementSibling).toHaveTextContent(/Home Network/);
  expectIncomplete(document.querySelector('form')!);
  expect(code).toHaveAttribute('aria-invalid', 'true');
  expect(code).toHaveAttribute('autofocus');
  expect(code).toHaveAccessibleDescription(
    /That code is not right.*Home Network/,
  );
  expect(document.querySelector('form')).toHaveAttribute(
    'action',
    '/door/return',
  );
  expect(document.querySelector('form')).toHaveAccessibleDescription(
    'That code is not right.',
  );
  expect(document.querySelector('input[name="returnMatchId"]')).toHaveValue(
    'a',
  );
});

it.each([undefined, 'a'])(
  'separates a running seat from code entry (%s)',
  (match) => {
    expect(
      show((res) => writeEntryPage(res, 409, BATTLE_STARTED, '', match)),
    ).toBe(409);
    expect(document.querySelector('[role="alert"]')).toHaveTextContent(
      BATTLE_STARTED,
    );
    expect(
      document.body.textContent?.match(/browser you joined with/g),
    ).toHaveLength(1);
    expect(document.body).toHaveTextContent(/contact the host/i);
    expect(document.querySelector('summary')).toHaveTextContent(
      'Enter Code for an Open Lobby',
    );
    expect(document.querySelector('details')).toHaveTextContent(
      /cannot restore your seat/i,
    );
    const form = document.querySelector('form')!;
    expect(form.closest('details:not([open])')).not.toBeNull();
    expect(form.querySelector('button:not([formaction])')).toHaveTextContent(
      'Join Open Lobby',
    );
    expectIncomplete(form);
    expect(form.querySelector('[autofocus]')).toBeNull();
    expect(form.getAttribute('action')).toBe(match ? '/door/return' : '/door');
    expect(new FormData(form).get('returnMatchId')).toBe(match ?? null);
    const ask = document.querySelector<HTMLButtonElement>(
      'button[formaction="/door/ask"]',
    )!;
    expect(ask).toHaveTextContent('Ask to Join');
    expect(ask.closest('details')).toBeNull();
    expectPrimary(ask);
    expect(ask.form).toBe(form);
    expect(ask.formNoValidate).toBe(true);
    const name =
      document.querySelector<HTMLInputElement>('input[name="name"]')!;
    expect(document.querySelectorAll('input[name="name"]')).toHaveLength(1);
    expect(name.closest('details')).toBeNull();
    expect(name).toHaveAccessibleName('Your Name');
    name.value = 'Robin';
    expect(new FormData(form).get('name')).toBe('Robin');
  },
);

it('allows a name-only request for the same game as the code form', () => {
  show((res) => writeEntryPage(res, 200, '', '', 'battle-A'));
  const ask = document.querySelector('button[formaction="/door/ask"]')!;
  expect(ask).toHaveTextContent('Ask to Join');
  expect(ask).toHaveAttribute('formnovalidate');
  expect(ask.closest('form')).toBe(
    document.querySelector('#name')?.closest('form'),
  );
  expect(new FormData(ask.closest('form')!).get('returnMatchId')).toBe(
    'battle-A',
  );
  expect(getComputedStyle(ask).backgroundColor).not.toBe('rgb(251, 191, 36)');
});
