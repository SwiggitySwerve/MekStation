/**
 * The page and the file of a shared design, sent over a real loopback server
 * so that Node checks every header.
 *
 * @jest-environment node
 */
import type { Server, ServerResponse } from 'node:http';

import { createServer } from 'node:http';

import { writeDesignFile, writeDesignPage } from '../homeDoorDesignPage';
import { writeRefusal } from '../homeDoorPages';

const hostile = {
  unitId: 'custom-1',
  version: 1,
  name: `<script>alert("x")</script> Ñandú's & Co`,
  filename: `..\r\nSet-Cookie: a=1; "Ñandú" (x)'*.mtf`,
  text: 'chassis:Ñandú\r\nquirk:"<b>"\n\u0000end',
};

async function serve(write: (res: ServerResponse) => void): Promise<Response> {
  const server: Server = createServer((_req, res) => write(res));
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  const { port } = server.address() as { port: number };
  const response = await fetch(`http://127.0.0.1:${port}/`);
  const body = await response.arrayBuffer();
  server.closeAllConnections();
  server.close();
  return new Response(body, response);
}

const SECURITY = [
  'content-security-policy',
  'cache-control',
  'referrer-policy',
  'x-content-type-options',
  'x-frame-options',
  'cross-origin-resource-policy',
];

it('names the design harmlessly and offers its file', async () => {
  const response = await serve((res) => writeDesignPage(res, hostile));
  const html = await response.text();
  expect(response.status).toBe(200);
  expect(html).not.toContain('<script');
  expect(html).toContain(
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; Ñandú&#39;s &amp; Co',
  );
  expect(html).toContain('<form method="get">');
  expect(html).toContain('<input type="hidden" name="file" value="1">');
  expect(html).toContain('<button type="submit">Download Design</button>');
  expect(html).toContain('Import Unit');
});

it('sends the page and the file with the security headers of the door', async () => {
  const door = await serve((res) => writeRefusal(res));
  for (const write of [writeDesignPage, writeDesignFile]) {
    const response = await serve((res) => write(res, hostile));
    for (const name of SECURITY)
      expect(response.headers.get(name)).toBe(door.headers.get(name));
  }
});

it('sends the file text byte for byte as an attachment', async () => {
  const response = await serve((res) => writeDesignFile(res, hostile));
  expect(Buffer.from(await response.arrayBuffer())).toEqual(
    Buffer.from(hostile.text, 'utf8'),
  );
  expect(response.headers.get('content-type')).toBe('application/octet-stream');
  expect(response.headers.get('set-cookie')).toBeNull();
  const disposition = response.headers.get('content-disposition')!;
  const [, plain, encoded] =
    /^attachment; filename="([^"]*)"; filename\*=UTF-8''(\S+)$/.exec(
      disposition,
    )!;
  expect(plain).toMatch(/^[A-Za-z0-9 _.()-]+$/);
  expect(plain).not.toMatch(/^\./);
  expect(plain.endsWith('.mtf')).toBe(true);
  expect(encoded).toMatch(/^[A-Za-z0-9%_.!~-]+$/);
  expect(decodeURIComponent(encoded)).toContain('"Ñandú" (x)\'*.mtf');
  expect(decodeURIComponent(encoded)).not.toMatch(/[\r\n/\\]/);
});
