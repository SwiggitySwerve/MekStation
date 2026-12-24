/**
 * The only pages the home door writes itself: the code form, and a refusal in
 * plain words. No script, no file of the app.
 */

import type { ServerResponse } from 'node:http';

const HEADERS = {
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

function write(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, HEADERS);
  res.end(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MekStation</title><style>${STYLE}</style></head><body>${body}</body></html>`,
  );
}

/** The code form. `problem` is one of the door's own sentences. */
export function writeEntryPage(
  res: ServerResponse,
  status: number,
  problem = '',
): void {
  write(
    res,
    status,
    `<h1>Join a Battle</h1>
<p>Ask the host for the code on their screen.</p>
${problem ? `<p class="problem" role="alert">${problem}</p>` : ''}
<form method="post" action="/door">
<label for="code">Code</label><input id="code" name="code" autocomplete="off" autocapitalize="characters" required maxlength="16">
<label for="name">Your Name</label><input id="name" name="name" autocomplete="nickname" required maxlength="64">
<button type="submit">Join Battle</button>
</form>
<p>This joins one battle. Joining a co-op campaign from another computer is not possible yet.</p>`,
  );
}

export function writeRefusal(res: ServerResponse): void {
  write(
    res,
    403,
    `<h1>Not Available Here</h1>
<p>From another computer you can only play the battle you were invited to. Joining a co-op campaign from another computer is not possible yet.</p>
<p><a style="color:#67e8f9" href="/">Back to the battle</a></p>`,
  );
}
