/**
 * What the home door writes for a shared design: a page with its name and a
 * Download button, and the file. The button asks for the page's own address
 * with `?file=1`, which the door answers with writeDesignFile.
 */

import type { ServerResponse } from 'node:http';

import type { IDesignShelf, IShelvedDesign } from './homeDoorDesigns';

import { PAGE_HEADERS, writePage, writeRefusal } from './homeDoorPages';

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ENTITIES[character]!);

export function writeDesignPage(
  res: ServerResponse,
  design: IShelvedDesign,
): void {
  writePage(
    res,
    200,
    `<h1>${escapeHtml(design.name)}</h1>
<p>Download the file, then add it with Import Unit on the My Units page of your own MekStation.</p>
<form method="get">
<input type="hidden" name="file" value="1">
<button type="submit">Download Design</button>
</form>`,
  );
}

/**
 * Two names for the file: a plain ASCII one, and the full one in the RFC 5987
 * form. Neither can end the header or name a folder.
 */
function attachment(filename: string): string {
  const plain = filename
    .replace(/[^A-Za-z0-9 _.()-]/g, '_')
    .replace(/^\./, '_');
  // Through UTF-8 so a lone surrogate cannot make encodeURIComponent throw.
  const full = Buffer.from(filename)
    .toString()
    .replace(/[\u0000-\u001f\u007f/\\]/g, '_');
  const encoded = encodeURIComponent(full).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

export function writeDesignFile(
  res: ServerResponse,
  design: IShelvedDesign,
): void {
  const body = Buffer.from(design.text, 'utf8');
  res.writeHead(200, {
    ...PAGE_HEADERS,
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': attachment(design.filename),
    'Content-Length': body.length,
  });
  res.end(body);
}

/** Answers `/design/<token>`: the page, or with `?file=1` the file. */
export function answerDesign(
  shelf: IDesignShelf,
  res: ServerResponse,
  { path, query }: { readonly path: string; readonly query: string },
): void {
  const token = /^\/design\/([\w-]{43})$/.exec(path)?.[1];
  const design = token ? shelf.take(token) : undefined;
  if (!token || !['', '?file=1'].includes(query)) return writeRefusal(res);
  if (!design)
    return writePage(
      res,
      404,
      '<h1>Design Not Shared</h1><p>This link does not work any more. Ask the person who sent it to share the design again.</p>',
    );
  return query ? writeDesignFile(res, design) : writeDesignPage(res, design);
}
