/**
 * The code form and a refusal in plain words, and the look and headers of
 * every page the home door writes itself. No script, no file of the app.
 */

import type { ServerResponse } from 'node:http';

import {
  ASK_TO_JOIN,
  BATTLE_STARTED,
  RETURN_TO_GAME,
} from '@/lib/multiplayer/homeDoorGame';
import { homeEntry } from '@/lib/multiplayer/homeDoorStatus';

export const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Cache-Control': 'no-store',
  // Not `no-referrer`: that makes a browser send `Origin: null` with the form.
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

// The door serves no app assets. Match the default theme and the primary
// button in src/components/ui, including the fine-pointer rule in controlSize.
const STYLE = `
body{font:16px/1.5 system-ui,sans-serif;background:#0c0f11;color:#f6f4ed;max-width:24rem;margin:3rem auto;padding:0 1rem;overflow-wrap:anywhere}
h1{font-size:1.875rem;line-height:1.2;margin:0 0 .5rem}
p{margin:.5rem 0 1rem;color:#b6bfc6}
.hint,.problem{font-size:.875rem;margin:.25rem 0}
.problem{color:#fca5a5}
input[aria-invalid]{border-color:#fca5a5}
summary{cursor:pointer;line-height:44px;font-weight:600;padding:0 .75rem;border-radius:6px;background:#14181a}
summary:hover{background:#20272b}
input::placeholder{color:#a2acb3;opacity:1}
input + .problem{margin-top:.5rem}
strong{color:#f6f4ed}
main:has(> a,> details){margin-top:22svh}
label{display:block;margin:1rem 0 .25rem;font-size:.875rem;font-weight:500}
input,button,a{box-sizing:border-box;width:100%;min-height:44px;padding:4px 12px;border:1px solid transparent;border-radius:6px}
@media (min-width:768px) and (pointer:fine){input,button,a{min-height:32px}summary{line-height:32px}}
input{font:inherit;line-height:1.25;border-color:#87929a;background:#14181a;color:inherit}
button,a{display:flex;align-items:center;justify-content:center;margin-top:1.25rem;font:500 .875rem/1.25rem system-ui,sans-serif;text-align:center;text-decoration:none;background:#fbbf24;color:#07121c;cursor:pointer}
button:hover,a:hover{background:#f59e0b}
form:invalid button:not([formaction]){background:transparent;border-color:#87929a;color:inherit}
form:invalid button:not([formaction]):hover{background:#14181a}
form:valid .required{visibility:hidden}
.secondary{margin-top:.5rem;background:transparent;border-color:#87929a;color:inherit}
.secondary:hover{background:#14181a}
input:focus,:focus-visible{outline:2px solid #f6f4ed;outline-offset:2px}`;

export function writePage(
  res: ServerResponse,
  status: number,
  body: string,
): void {
  res.writeHead(status, PAGE_HEADERS);
  res.end(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MekStation</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`,
  );
}

/**
 * The code form. `problem` is one of the door's own sentences; `code` comes
 * from a scanned link (`readHomeEntry`), so it holds only letters and digits.
 */
export function writeEntryPage(
  res: ServerResponse,
  status: number,
  problem = '',
  code = '',
  returnMatchId?: string,
): void {
  const started = problem === BATTLE_STARTED;
  const alert = problem
    ? `<p id="problem" role="alert"${started ? '' : ' class="problem"'}>${problem}</p>`
    : '';
  const codeError = status === 401;
  const focusCode = !code && (!problem || codeError);
  const codeAttributes = code
    ? `value="${code}"`
    : `placeholder="XXXX XXXX" aria-describedby="${codeError ? 'problem ' : ''}code-hint"`;
  // Keep one name and match selection for both submissions. During a battle
  // the request stays visible while the lobby code is behind the disclosure.
  const nameField = `<label for="name">Your Name</label>
<input id="name" name="name" form="entry" autocomplete="nickname" required maxlength="64"${code ? ' autofocus' : ''} aria-describedby="required">
<p id="required" class="hint required">${started ? 'Enter your name to ask for your seat.' : code ? 'Enter your name to join.' : 'Enter your name. You can ask to join without a code.'}</p>`;
  const ask = `<button type="submit" form="entry" ${started ? '' : 'class="secondary" '}formaction="${ASK_TO_JOIN}" formnovalidate>Ask to Join</button>`;
  const form = `<form method="post" action="${returnMatchId ? RETURN_TO_GAME : '/door'}" id="entry"${problem && !started ? ' aria-describedby="problem"' : ''}>
${returnMatchId ? `<input type="hidden" name="returnMatchId" value="${encodeURIComponent(returnMatchId)}">` : ''}
<label for="code">Code</label>
<input id="code" name="code" autocomplete="off" autocapitalize="characters" required maxlength="16" ${codeAttributes}${codeError ? ' aria-invalid="true"' : ''}${focusCode ? ' autofocus' : ''}>
${codeError ? alert : ''}
${code ? '' : '<p id="code-hint" class="hint">Ask the host for the current Home Network code.</p>'}
${started ? '' : nameField}
<button type="submit"${started ? ' class="secondary"' : ''}>${started ? 'Join Open Lobby' : 'Join Game'}</button>
${started ? '' : ask}
</form>`;
  if (started) {
    return writePage(
      res,
      status,
      `<h1>How to Rejoin</h1>
${alert}
<p>If you can’t use that browser, contact the host to move your seat.</p>
${nameField}
${ask}
<details><summary>Enter Code for an Open Lobby</summary>
<p>A code cannot restore your seat in this battle. For a different game, use the host’s new link.</p>
${form}</details>`,
    );
  }
  writePage(
    res,
    status,
    `<h1>Join a Game</h1>
${codeError ? '' : alert}
<p>Returning? Use the browser you joined with to find your seat.</p>
${form}`,
  );
}

export function writeBookmarkChoice(
  res: ServerResponse,
  confirmedPage: string,
  status = 409,
): void {
  writePage(
    res,
    status,
    `<h1>Check the Battle</h1>
<p>The host may have a different battle open. If so, close this page and ask for a new link.</p>
<p><strong>Continue only if the host confirms this is your battle.</strong></p>
<a href="${confirmedPage}">Open the Current Game</a>`,
  );
}

/** Sent with the session cookie; the browser goes on by itself, now with it. */
export function writeWayIn(res: ServerResponse, page = '/'): void {
  writePage(
    res,
    200,
    `<meta http-equiv="refresh" content="0;url=${page}"><h1>Welcome</h1>
<p><a href="${page}">Go to the Game</a></p>`,
  );
}

/** The first page while only designs are shared. */
export function writeNoGame(res: ServerResponse): void {
  writePage(
    res,
    200,
    '<h1>No Game to Join</h1><p>Ask the host to let you join a game, then load this page again.</p>',
  );
}

export function writeRefusal(
  res: ServerResponse,
  returnMatchId?: string,
): void {
  writePage(
    res,
    403,
    `<h1>Link Not Available Here</h1>
<p>To return to your seat, open this link in the browser you joined with.</p>
<p>Joining with a new invitation? Ask the host for the code under Home Network.</p>
<a href="${homeEntry(returnMatchId)}">Join a Game</a>`,
  );
}
