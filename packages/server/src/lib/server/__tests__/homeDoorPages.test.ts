/** @spec src/components/ui/UI-SCORE.md — guest actions work without the app shell. */
import type { ServerResponse } from 'node:http';

import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';

import {
  writeBookmarkChoice,
  writeEntryPage,
  writeRefusal,
  writeWaitingPage,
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
  const code = form.querySelector<HTMLInputElement>('#code')!;
  expect(code.value).toBe('ABCD1234');
  expect(getComputedStyle(code).fontFamily).toMatch(/monospace/);
  expect(getComputedStyle(code).backgroundPosition).toContain('4ch');
  expect(form.querySelectorAll('[name="code"]')).toHaveLength(1);
  expect(getComputedStyle(form.querySelector('label[for="name"]')!).color).toBe(
    'rgb(251, 191, 36)',
  );
  expect(form.querySelector('#code')).toHaveAccessibleDescription(
    'Code filled from your invitation.',
  );
  expect(document.body).not.toHaveTextContent(
    /leave it blank|or ask the host/i,
  );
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
  expect(getComputedStyle(form.querySelector('#required')!).display).toBe(
    'none',
  );
  expectPrimary(submit);
  expect(
    getComputedStyle(form.querySelector('label[for="name"]')!).color,
  ).not.toBe('rgb(251, 191, 36)');
  expect(
    getComputedStyle(form.querySelector('button[formaction]')!).backgroundColor,
  ).toBe('rgba(0, 0, 0, 0)');
});

it('explains both paths before the fields and offers recovery without guessing why', () => {
  show((res) => writeEntryPage(res, 200));
  expect(document.querySelector('main')!.textContent).toMatch(
    /Enter your name[\s\S]+invitation code[\s\S]+ask the host[\s\S]+Returning\?[\s\S]+Your Name[\s\S]+Invitation Code/,
  );
  expect(document.body).toHaveTextContent(
    /if your seat didn’t open.*device that controls it/i,
  );
  expect(document.body).toHaveTextContent(/Ask to Join to request a move/i);
  expect(document.body).not.toHaveTextContent(
    /browser you joined with|switched devices|revoked/i,
  );
  expect(document.querySelectorAll('input:required')).toHaveLength(2);
  const form = document.querySelector('form')!;
  expectIncomplete(form);
  form.querySelector<HTMLInputElement>('#name')!.value = 'Robin';
  expectIncomplete(form);
  expect(document.querySelector('[autofocus]')).toBe(
    document.querySelector('#name'),
  );
  expect(document.querySelector('#code')).toHaveAccessibleDescription(
    /Home Network.*leave blank.*Ask to Join/i,
  );
  expect(document.querySelector('#code')).toHaveAttribute(
    'placeholder',
    'XXXX XXXX',
  );
});

it('puts seat recovery before the form even when the game is selected', () => {
  show((res) => writeEntryPage(res, 200, '', '', 'battle-A'));
  const form = document.querySelector('form')!;
  expect(form.previousElementSibling).toHaveTextContent(
    /Returning.*Ask to Join.*request a move/i,
  );
  expect(new FormData(form).get('returnMatchId')).toBe('battle-A');
  expect(form).toHaveAttribute('action', '/door/return');
  expect(document.body).not.toHaveTextContent(
    /no active seat|lost your seat|switched devices|revoked/i,
  );
});

const confirmed = '/multiplayer/lobby/ABC234?game=current';

it('emphasizes the check word and keeps code entry an optional lobby alternative', () => {
  expect(show((res) => writeWaitingPage(res, 'Umbrella', 'battle-A'))).toBe(
    200,
  );
  expect(document.querySelector('meta[http-equiv="refresh"]')).toHaveAttribute(
    'content',
    '2',
  );
  const word = document.querySelector('strong')!;
  expect(word).toHaveTextContent(/^Umbrella$/);
  expect(getComputedStyle(word).display).toBe('block');
  expect(getComputedStyle(word).fontSize).toBe('2.5rem');
  expect(document.body).toHaveTextContent(
    /Check word Umbrella.*host.*Allow only if.*match/i,
  );
  expect(document.body).toHaveTextContent(
    /returning.*host.*player name.*choose your seat/i,
  );
  expect(document.body).toHaveTextContent(/doesn’t cancel your request/i);
  expect(document.body).toHaveTextContent(
    /stay here for approval.*open lobby.*instead/i,
  );
  const link = document.querySelector('a')!;
  expect(link).toHaveAccessibleName('Enter Code');
  expect(link).toHaveAttribute('href', '/?game=battle-A');
  expect(getComputedStyle(link).minHeight).toBe('44px');
  expect(getComputedStyle(link).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

it('explains a stopped wait without attributing a decline or losing the game', () => {
  expect(show((res) => writeRefusal(res, 'battle-A'))).toBe(403);
  expect(document.querySelector('h1')).toHaveTextContent('Request Unavailable');
  expect(document.body).toHaveTextContent(
    /couldn’t confirm approval.*stop waiting.*Ask the host.*invitation.*Home Network.*Returning\?/i,
  );
  expect(document.querySelector('h1 + p')).toHaveTextContent(
    /^We couldn’t confirm approval/,
  );
  expect(document.body).not.toHaveTextContent(
    /declined|expired|switched devices|browser you joined with/i,
  );
  expect(document.querySelector('meta[http-equiv="refresh"]')).toBeNull();
  expect(document.querySelector('a')).toHaveAccessibleName(
    'Back to Join Options',
  );
  expect(document.querySelector('a')).toHaveAttribute(
    'href',
    '/?game=battle-A',
  );
});

it('helps a guest check a bookmark before going ahead', () => {
  expect(show((res) => writeBookmarkChoice(res, confirmed))).toBe(409);
  expect(document.querySelector('h1')?.textContent).toBe('Check the Battle');
  expect(document.querySelector('meta[http-equiv="refresh"], form')).toBeNull();
  expect(document.querySelectorAll('a')).toHaveLength(1);
  expect(document.querySelector('h1 + p')).toHaveTextContent(
    /^Ask the host to confirm/i,
  );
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
  expect(document.querySelector('main p')).toBe(alert);
  expect(alert.nextElementSibling).toHaveTextContent(
    /Check.*8-character invitation code.*host.*Home Network/i,
  );
  expect(alert.nextElementSibling).toHaveTextContent(/Home Network/);
  expectIncomplete(document.querySelector('form')!);
  expect(code).toHaveAttribute('aria-invalid', 'true');
  expect(code).toHaveAttribute('autofocus');
  expect(document.querySelectorAll('[autofocus]')).toHaveLength(1);
  const form = document.querySelector('form')!;
  const ask = form.querySelector('button[formaction]')!;
  form.querySelector('#name')!.setAttribute('value', 'Robin');
  expectPrimary(ask);
  code.setAttribute('value', 'ABCD1234');
  expectPrimary(form.querySelector('button:not([formaction])')!);
  expect(getComputedStyle(ask).backgroundColor).toBe('rgba(0, 0, 0, 0)');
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

it('leads with a retry problem without repeating the normal invitation instructions', () => {
  const problem = 'Too many requests. Try again in two minutes.';
  show((res) => writeEntryPage(res, 429, problem, '', 'battle-A'));
  expect(document.querySelector('h1 + [role="alert"]')).toHaveTextContent(
    problem,
  );
  expect(
    document.querySelector('form')?.previousElementSibling,
  ).toHaveTextContent(problem);
  expect(document.querySelector('form')).toHaveAccessibleDescription(problem);
  expect(
    new FormData(document.querySelector('form')!).get('returnMatchId'),
  ).toBe('battle-A');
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
    expect(document.body).toHaveTextContent(/host.*move your seat here/i);
    expect(getComputedStyle(document.querySelector('details')!).marginTop).toBe(
      '1.5rem',
    );
    expect(document.querySelector('summary')).toHaveTextContent(
      'Enter Code for an Open Lobby',
    );
    expect(document.querySelector('details')).toHaveTextContent(
      /name above.*cannot restore your seat.*new link/i,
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
    expect(ask).toHaveAccessibleName('Request My Seat');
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
    const lobby = form.querySelector('button:not([formaction])')!;
    const details = document.querySelector('details')!;
    details.open = true;
    expectPrimary(ask);
    expectIncomplete(form);
    form.querySelector('#code')!.setAttribute('value', 'ABCD1234');
    expectPrimary(lobby);
    expect(getComputedStyle(ask).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    details.open = false;
    expectPrimary(ask);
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
  const form = ask.closest('form')!;
  expect(getComputedStyle(ask).backgroundColor).not.toBe('rgb(251, 191, 36)');
  const join = form.querySelector('button:not([formaction])')!;
  expect(join).toHaveAccessibleName('Join Game With Code');
  const code = form.querySelector<HTMLInputElement>('#code')!;
  form.querySelector<HTMLInputElement>('#name')!.setAttribute('value', 'Robin');
  expectIncomplete(form);
  expectPrimary(ask);
  code.setAttribute('value', 'ABCD1234');
  expectPrimary(join);
  expect(getComputedStyle(ask).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  code.setAttribute('value', '');
  expectPrimary(ask);
  expectIncomplete(form);
});
