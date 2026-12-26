/** @spec src/components/ui/UI-SCORE.md — guest actions work without the app shell. */
import type { ServerResponse } from 'node:http';

import { readFileSync } from 'node:fs';

import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';

import {
  writeBookmarkChoice,
  writeDeclined,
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

const codeAction = 'button:not([formaction])';
const askAction = 'button[formaction]';

function expectIncomplete(form: HTMLFormElement): void {
  const submit = form.querySelector(codeAction)!;
  expect(form.checkValidity()).toBe(false);
  expect(submit).toBeEnabled();
  expect(getComputedStyle(submit).backgroundColor).toBe('rgba(0, 0, 0, 0)');
}

it('gives the code form a touch-sized primary action without changing submission', () => {
  show((res) => writeEntryPage(res, 200, '', 'ABCD1234'));
  const form = document.querySelector('form')!;
  expect(form.method).toBe('post');
  expect(form.getAttribute('action')).toBe('/door/code');
  expect(new FormData(form).get('code')).toBe('ABCD1234');
  const code = form.querySelector<HTMLInputElement>('#code')!;
  expect(code.value).toBe('ABCD1234');
  expect(getComputedStyle(code).fontFamily).toMatch(/monospace/);
  const preview = code.nextElementSibling!;
  expect(preview).toHaveAttribute('aria-hidden', 'true');
  expect(preview).toHaveTextContent(/^ABCD 1234$/);
  expect(getComputedStyle(preview).display).toBe('flex');
  expect(getComputedStyle(preview).pointerEvents).toBe('none');
  expect(code).toHaveAccessibleName('Invitation Code');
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
  expect(getComputedStyle(submit).borderColor).toBe('rgb(251, 191, 36)');
  expect(submit).toHaveAccessibleDescription(/Enter your name/);
  form.querySelector('input[name="name"]')!.setAttribute('value', 'Robin');
  expect(form.checkValidity()).toBe(true);
  expect(getComputedStyle(form.querySelector('#required')!).display).toBe(
    'none',
  );
  expectPrimary(submit);
  expect(
    getComputedStyle(form.querySelector('label[for="name"]')!).color,
  ).not.toBe('rgb(251, 191, 36)');
  expect(getComputedStyle(form.querySelector(askAction)!).backgroundColor).toBe(
    'rgba(0, 0, 0, 0)',
  );
});

it('uses only the editable field when a guest clears the scanned invitation', () => {
  show((res) => writeEntryPage(res, 200, '', 'ABCD1234', 'battle-A'));
  const form = document.querySelector('form')!;
  const code = form.querySelector<HTMLInputElement>('#code')!;
  form.querySelector('#name')!.setAttribute('value', 'Robin');
  code.focus();
  expect(getComputedStyle(code.nextElementSibling!).display).toBe('none');
  code.setAttribute('value', '');
  code.blur();
  expect(getComputedStyle(code.nextElementSibling!).display).toBe('none');
  expect(new FormData(form).get('code')).toBe('');
  expect(new FormData(form).get('returnMatchId')).toBe('battle-A');
  expectIncomplete(form);
  expectPrimary(form.querySelector(askAction)!);
});

it('puts the name first and ties conditional seat help to Ask to Join', () => {
  show((res) => writeEntryPage(res, 200));
  expect(document.querySelector('main')!.textContent).toMatch(
    /Enter your name[\s\S]+invitation code[\s\S]+ask the host[\s\S]+Your Name[\s\S]+Invitation Code[\s\S]+Ask to Join[\s\S]+Returning\?/,
  );
  expect(document.body).toHaveTextContent(/Returning.*device with your seat/i);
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

it('points to a name-only request without inferring who holds the selected seat', () => {
  show((res) => writeEntryPage(res, 200, '', '', 'battle-A'));
  const form = document.querySelector('form')!;
  const ask = form.querySelector(askAction)!;
  expect(ask).toHaveAccessibleDescription(
    /Ask to Join.*open lobby or a campaign/i,
  );
  expect(ask.nextElementSibling).toHaveTextContent(
    /Returning.*Ask to Join.*request a move/i,
  );
  expect(ask).toHaveAccessibleDescription(
    /name.*Returning.*device with your seat/i,
  );
  expect(getComputedStyle(ask).borderColor).toBe('rgb(251, 191, 36)');
  expect(getComputedStyle(ask).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  const join = form.querySelector(codeAction)!;
  expect(getComputedStyle(join).borderColor).not.toBe('rgb(251, 191, 36)');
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

it('explains a page that cannot continue without attributing a cause or losing the game', () => {
  expect(show((res) => writeRefusal(res, 'battle-A'))).toBe(403);
  expect(document.querySelector('h1')).toHaveTextContent('Request Unavailable');
  expect(document.body).toHaveTextContent(
    /can’t continue.*if you were waiting for approval, you can stop.*Ask to Join.*open lobby or a campaign.*Returning\?/i,
  );
  expect(document.querySelector('h1 + p')).toHaveTextContent(
    /^This page can’t continue\./,
  );
  expect(document.body).not.toHaveTextContent(
    /declined|expired|couldn’t confirm|again|switched devices|browser you joined with/i,
  );
  expect(document.querySelector('meta[http-equiv="refresh"]')).toBeNull();
  const link = document.querySelector('a')!;
  expect(link.previousElementSibling).toHaveTextContent(/^Returning\?/);
  expect(link.nextElementSibling).toBeNull();
  expect(link).toHaveAccessibleName('Back to Join Options');
  expect(link).toHaveAttribute('href', '/?game=battle-A');
});

it('says that the host declined and leaves asking again to the guest', () => {
  expect(show((res) => writeDeclined(res, 'battle-A'))).toBe(403);
  expect(document.querySelector('h1')).toHaveTextContent('The Host Declined');
  expect(document.body).toHaveTextContent(
    /host did not let you in\. Speak to them before you ask again/,
  );
  expect(document.querySelector('meta[http-equiv="refresh"]')).toBeNull();
  const link = document.querySelector('a')!;
  expect(link).toHaveAccessibleName('Back to Join Options');
  expect(link).toHaveAttribute('href', '/?game=battle-A');
});

it('writes every page in the typeface of the app', () => {
  show((res) => writeWaitingPage(res, 'Umbrella', 'battle-A'));
  const app = readFileSync('src/styles/globals.css', 'utf8');
  const [, face] = /font-family: (Arial[^;]*);/.exec(app)!;
  for (const part of [document.body, document.querySelector('a')!])
    expect(getComputedStyle(part).fontFamily).toBe(face);
});

it.each([
  [undefined, confirmed],
  [403, '/?game=battle-A'],
  [412, '/?game=battle-B'],
] as const)(
  'offers one explicit choice and a quiet exit for %s → %s',
  (status, target) => {
    const result = show((res) => writeBookmarkChoice(res, target, status));
    expect(result).toBe(status ?? 409);
    const question = document.querySelector('#check')!;
    expect(question.querySelector('h1')).toHaveTextContent(
      /^Check the Battle$/,
    );
    expect(
      document.querySelector('meta[http-equiv="refresh"], form, [autofocus]'),
    ).toBeNull();
    const link = question.querySelector('a')!;
    expect(document.querySelectorAll('a:not(.quiet)')).toHaveLength(1);
    expect(document.body.textContent?.match(/confirm/gi)).toHaveLength(1);
    const check = link.previousElementSibling!;
    expect(check).toHaveTextContent(
      /^Confirm the battle with the host\. Continue only if it matches\.$/,
    );
    expect(link).toHaveAccessibleName('Open the Current Game');
    expect(link).toHaveAttribute('href', target);
    expect(getComputedStyle(link).minHeight).toBe('44px');
    expect(getComputedStyle(link).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  },
);

it('leads an unsure guest to a new link, with a quiet way back to the choice', () => {
  show((res) => writeBookmarkChoice(res, confirmed));
  const question = document.querySelector<HTMLElement>('#check')!;
  const later = document.querySelector<HTMLElement>('#later')!;
  const [notNow, back] = [question, later].map(
    (part) => part.querySelector<HTMLAnchorElement>('a.quiet')!,
  );
  expect(notNow).toHaveTextContent(/^Not Now$/);
  expect(notNow.previousElementSibling).toHaveTextContent(
    /^Different battle or unsure\?$/,
  );
  // Both stay on this page and send nothing.
  expect(notNow).toHaveAttribute('href', '#later');
  expect(back).toHaveAttribute('href', '#check');
  for (const link of [notNow, back]) {
    expect(getComputedStyle(link).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(link).minHeight).toBe('44px');
    expect(getComputedStyle(link).textAlign).toBe('left');
  }
  expect(later.querySelector('h1')).toHaveTextContent(/^Game Not Opened$/);
  expect(later.querySelector('h1 + p')).toHaveTextContent(
    /^Ask the host for a new link\. You can close this tab\.$/,
  );
  expect(later.lastElementChild).toBe(back);
  expect(back).toHaveTextContent(/^Back to Check the Battle$/);

  try {
    for (const away of [false, true, false]) {
      window.location.hash = away ? '#later' : '#check';
      // jsdom keeps computed styles until the document changes.
      document.body.toggleAttribute('data-moved');
      expect(getComputedStyle(later).display === 'none').toBe(!away);
      expect(getComputedStyle(question).display === 'none').toBe(away);
    }
  } finally {
    window.location.hash = '';
  }
});

it.each([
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
  expect(
    document.querySelector('form input:not([type="hidden"])'),
  ).toHaveAccessibleName('Your Name');
  expect(alert).toHaveTextContent(/That code is not right.*8 characters/i);
  expect(alert.nextElementSibling).toHaveTextContent(
    /host.*Home Network.*Leave blank/i,
  );
  expectIncomplete(document.querySelector('form')!);
  expect(code).toHaveAttribute('aria-invalid', 'true');
  expect(code).toHaveAttribute('autofocus');
  expect(document.querySelectorAll('[autofocus]')).toHaveLength(1);
  const form = document.querySelector('form')!;
  const ask = form.querySelector(askAction)!;
  const retry = form.querySelector(codeAction)!;
  expect(getComputedStyle(retry).borderColor).toBe('rgb(251, 191, 36)');
  expect(retry).toHaveAccessibleDescription(/name.*code/i);
  expect(getComputedStyle(ask).borderColor).not.toBe('rgb(251, 191, 36)');
  form.querySelector('#name')!.setAttribute('value', 'Robin');
  expectPrimary(ask);
  code.setAttribute('value', 'ABCD1234');
  expectPrimary(form.querySelector(codeAction)!);
  expect(getComputedStyle(ask).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(code).toHaveAccessibleDescription(
    /That code is not right.*Home Network/,
  );
  expect(document.querySelector('form')).toHaveAttribute(
    'action',
    '/door/return',
  );
  expect(document.querySelector('form')).toHaveAccessibleDescription(
    /That code is not right.*8 characters/i,
  );
  expect(document.querySelector('input[name="returnMatchId"]')).toHaveValue(
    'a',
  );
});

it('keeps the closed-door notice distinct from a fixable invitation', () => {
  const closed = 'The door is now closed. Ask the host.';
  show((res) => writeEntryPage(res, 401, closed, '', 'battle-A'));
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(closed);
  expect(document.body).not.toHaveTextContent(/to retry|check all 8/i);
  expect(document.querySelector('form')).toHaveAccessibleDescription(closed);
  const join = document.querySelector(codeAction)!;
  expect(getComputedStyle(join).borderColor).not.toBe('rgb(251, 191, 36)');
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
    expect(form.querySelector(codeAction)).toHaveTextContent('Join Open Lobby');
    expectIncomplete(form);
    expect(form.querySelector('[autofocus]')).toBeNull();
    expect(form.getAttribute('action')).toBe(
      match ? '/door/return' : '/door/code',
    );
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
    const lobby = form.querySelector(codeAction)!;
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
  const join = form.querySelector(codeAction)!;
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
