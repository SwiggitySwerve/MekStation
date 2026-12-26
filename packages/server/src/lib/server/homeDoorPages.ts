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
// Emphasize Ask to Join for a name alone and the invitation for both fields.
// A seat request yields only to a completed, expanded lobby form.
const OUTLINED = `:is(
  form:invalid button:not([formaction]),
  form #code:valid ~ button[formaction],
  form #name:invalid ~ button[formaction],
  button[formaction]:has(+ details[open] form:valid),
  .alternative a
)`;
const STYLE = `
body{font:16px/1.5 system-ui,sans-serif;background:#0c0f11;color:#f6f4ed;max-width:24rem;margin:3rem auto;padding:0 1rem;overflow-wrap:anywhere}
h1{font-size:1.875rem;line-height:1.2;margin:0 0 .5rem}
p{margin:.5rem 0 1rem;color:#b6bfc6}
.hint,.problem{font-size:.875rem;margin:.25rem 0}
.problem{color:#fca5a5}
input[aria-invalid]{border-color:#fca5a5}
summary{cursor:pointer;line-height:44px;font-weight:600;padding:0 .75rem;border-radius:6px;background:#14181a}
summary:hover{background:#20272b}
form label:has(+ #name:invalid){color:#fbbf24}
input::placeholder{color:#a2acb3;opacity:1}
input + .problem{margin-top:.5rem}
strong{color:#f6f4ed}
main:has(> a:last-child){margin-top:22svh}
details,form + .returning,a + .returning,.alternative{margin-top:1.5rem;padding-top:1rem;border-top:1px solid #394249}
.returning,.alternative{font-size:.875rem}
.word{margin:1.5rem 0;text-align:center}
.word strong{display:block;font-size:2.5rem;line-height:1.2;color:#fbbf24}
label{display:block;margin:1rem 0 .25rem;font-size:.875rem;font-weight:500}
input,button,a{box-sizing:border-box;width:100%;min-height:44px;padding:4px 12px;border:1px solid transparent;border-radius:6px}
@media (min-width:768px) and (pointer:fine){input,button,a{min-height:32px}summary{line-height:32px}}
input{font:inherit;line-height:1.25;border-color:#87929a;background:#14181a;color:inherit}
/* Keep the editable eight-character value intact. The divider sits halfway
   through the tracking after the fourth character of an untouched scan. */
#code[value]{font-family:ui-monospace,monospace;letter-spacing:.25em}
#code[value]:valid:not(:focus){background-image:linear-gradient(#87929a,#87929a);background-origin:content-box;background-position:calc(4ch + .875em) center;background-size:1px 1em;background-repeat:no-repeat}
#code[value]:user-valid:not(:focus){background-image:none}
button,a{display:flex;align-items:center;justify-content:center;margin-top:1.25rem;font:500 .875rem/1.25rem system-ui,sans-serif;text-align:center;text-decoration:none;background:#fbbf24;color:#07121c;cursor:pointer}
button:hover,a:hover{background:#f59e0b}
form button + button,.alternative a{margin-top:.5rem}
${OUTLINED}{background:transparent;border-color:#87929a;color:inherit}
${OUTLINED}:hover{background:#14181a}
#name:valid + .required{display:none}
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

// A first visit and a return without a usable seat can show the same page.
const RETURN_HELP = `<p class="returning"><strong>Returning?</strong> If your seat didn’t open, use the device that controls it or choose Ask to Join to request a move.</p>`;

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
  const focusName = !problem && !codeError;
  const codeAttributes = code ? `value="${code}"` : 'placeholder="XXXX XXXX"';
  const codeHint = code
    ? 'Code filled from your invitation.'
    : codeError
      ? 'Check the 8-character invitation code on the host’s Home Network panel.'
      : 'From Home Network.';
  // Keep one name and match selection for both submissions. During a battle
  // the request stays visible while the lobby code is behind the disclosure.
  const nameField = `<label for="name">Your Name</label>
<input id="name" name="name" form="entry" autocomplete="nickname" required maxlength="64"${focusName ? ' autofocus' : ''}${code ? ' aria-describedby="required"' : ''}>
${code ? '<p id="required" class="hint required">Enter your name to join.</p>' : ''}`;
  const ask = `<button type="submit" form="entry" formaction="${ASK_TO_JOIN}" formnovalidate>${started ? 'Request My Seat' : 'Ask to Join'}</button>`;
  const form = `<form method="post" action="${returnMatchId ? RETURN_TO_GAME : '/door'}" id="entry"${problem && !started ? ' aria-describedby="problem"' : ''}>
${returnMatchId ? `<input type="hidden" name="returnMatchId" value="${encodeURIComponent(returnMatchId)}">` : ''}
${started || codeError ? '' : nameField}
<label for="code">Invitation Code</label>
<input id="code" name="code" autocomplete="off" autocapitalize="characters" required maxlength="16" ${codeAttributes} aria-describedby="${codeError ? 'problem ' : ''}code-hint"${codeError ? ' aria-invalid="true" autofocus' : ''}>
${codeError ? alert : ''}
<p id="code-hint" class="hint">${codeHint}${started || code ? '' : ' Leave blank for Ask to Join.'}</p>
${codeError ? nameField : ''}
<button type="submit">${started ? 'Join Open Lobby' : 'Join Game With Code'}</button>
${started ? '' : ask}
</form>`;
  if (started) {
    return writePage(
      res,
      status,
      `<h1>How to Rejoin</h1>
${alert}
<p>If that doesn’t work, ask the host to move your seat here.</p>
${nameField}
${ask}
<details><summary>Enter Code for an Open Lobby</summary>
<p>Use the name above. A code cannot restore your seat. For a different game, use the host’s new link.</p>
${form}</details>`,
    );
  }
  const introduction =
    !problem && !code
      ? `<p>Enter your name. Use an invitation code or ask the host.</p>
${RETURN_HELP}`
      : '';
  writePage(
    res,
    status,
    `<h1>Join a Game</h1>
${codeError ? '' : alert}
${introduction}
${form}
${introduction ? '' : RETURN_HELP}`,
  );
}

/** The check word comes from the fixed list in homeDoorDevices. */
export function writeWaitingPage(
  res: ServerResponse,
  word: string,
  matchId: string,
): void {
  writePage(
    res,
    200,
    `<meta http-equiv="refresh" content="2">
<h1>Waiting for the Host</h1>
<p class="word">Check Word <strong>${word}</strong></p>
<p>Read this to the host. They should press Allow only if the words match.</p>
<p>Returning? Tell the host your player name so they can choose your seat.</p>
<div class="alternative">Stay here for approval. Need an open lobby instead? This link doesn’t cancel your request.
<a href="${homeEntry(matchId)}">Enter Code</a></div>`,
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
<p>Ask the host to confirm which battle is open. If it’s a different battle, close this page and ask for a new link.</p>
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
    `<h1>Request Unavailable</h1>
<p>We couldn’t confirm approval. You can stop waiting.</p>
<p>Ask the host for a new invitation or the code under Home Network.</p>
<a href="${homeEntry(returnMatchId)}">Back to Join Options</a>
${RETURN_HELP}`,
  );
}
