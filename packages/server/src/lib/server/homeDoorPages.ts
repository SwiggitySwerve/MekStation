/**
 * The code form and a refusal in plain words, and the look and headers of
 * every page the home door writes itself. No script, no file of the app.
 */

import type { ServerResponse } from 'node:http';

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

const STYLE = `body{font:16px system-ui,sans-serif;background:#0f172a;color:#e2e8f0;max-width:24rem;margin:3rem auto;padding:0 1rem}
label{display:block;margin:1rem 0 .25rem}
input,button{font:inherit;box-sizing:border-box;width:100%;padding:.6rem;border-radius:.4rem;border:1px solid #475569;background:#1e293b;color:inherit}
button{margin-top:1.25rem;background:#0e7490;border-color:#0e7490}
p.problem{color:#fca5a5}`;

export function writePage(
  res: ServerResponse,
  status: number,
  body: string,
): void {
  res.writeHead(status, PAGE_HEADERS);
  res.end(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MekStation</title><style>${STYLE}</style></head><body>${body}</body></html>`,
  );
}

/**
 * The code form. `problem` is one of the door's own sentences; `code` comes
 * from a scanned link (`scannedCode`), so it holds only letters and digits.
 */
export function writeEntryPage(
  res: ServerResponse,
  status: number,
  problem = '',
  code = '',
): void {
  writePage(
    res,
    status,
    `<h1>Join a Game</h1>
<p>${code ? 'The code is filled in. Type your name to join.' : 'Type your name, then ask to join or enter the host’s code.'}</p>
${problem ? `<p class="problem" role="alert">${problem}</p>` : ''}
<form method="post" action="/door">
<label for="code">Code</label><input id="code" name="code" autocomplete="off" autocapitalize="characters" required maxlength="16"${code && ` value="${code}"`}>
<label for="name">Your Name</label><input id="name" name="name" autocomplete="nickname" required maxlength="64">
<button type="submit">Join Game</button>
<button type="submit" formaction="/door/ask" formnovalidate>Ask to Join</button>
</form>
<p>Came before? Use the same browser and you keep your place.</p>`,
  );
}

export function writeBookmarkChoice(res: ServerResponse): void {
  writePage(
    res,
    409,
    `<h1>Check the Battle</h1>
<p>This link may be for a different battle. Ask the host which game is open.</p>
<p><a style="color:#67e8f9" href="/">Open the Current Game</a></p>`,
  );
}

/** Sent with the session cookie; the browser goes on by itself, now with it. */
export function writeWayIn(res: ServerResponse): void {
  writePage(
    res,
    200,
    `<meta http-equiv="refresh" content="0;url=/"><h1>Welcome</h1>
<p><a style="color:#67e8f9" href="/">Go to the game</a></p>`,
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

export function writeRefusal(res: ServerResponse): void {
  writePage(
    res,
    403,
    `<h1>Not Available Here</h1>
<p>Ask the host to let you back in.</p>
<p><a style="color:#67e8f9" href="/">Return to the Game or Enter a Code</a></p>`,
  );
}
