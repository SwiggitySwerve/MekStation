/**
 * @jest-environment node
 */

import { inflateSync } from 'node:zlib';

import { writeImagePdf, type IPixelPage } from '@/services/printing/imagePdf';

const LETTER = { width: 612, height: 792 };
const A4 = { width: 595.28, height: 841.89 };

/** An opaque page whose bytes differ between neighbours, rows and pages. */
function pixelPage(width: number, height: number, seed: number): IPixelPage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = index % 4 === 3 ? 255 : (index * 97 + seed * 31) % 256;
  }
  return { width, height, data };
}

function rgbOf(page: IPixelPage): Buffer {
  return Buffer.from(page.data.filter((_, index) => index % 4 !== 3));
}

/** Reads the file the way a viewer does: from `startxref` through the table. */
function readPdf(file: Buffer) {
  const text = file.toString('latin1');
  expect(text.startsWith('%PDF-1.4\n%')).toBe(true);
  const tail = /\nstartxref\n(\d+)\n%%EOF\n$/.exec(text);
  const xrefAt = Number(tail![1]);
  const table = /^xref\n0 (\d+)\n/.exec(text.slice(xrefAt));
  const size = Number(table![1]);
  const entriesAt = xrefAt + table![0].length;
  expect(text.slice(entriesAt, entriesAt + 20)).toBe('0000000000 65535 f \n');
  expect(text.slice(entriesAt + size * 20)).toMatch(
    new RegExp(`^trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n`),
  );

  const objects = new Map<number, { dict: string; stream?: Buffer }>();
  for (let id = 1; id < size; id += 1) {
    const entry = text.slice(entriesAt + id * 20, entriesAt + id * 20 + 20);
    expect(entry).toMatch(/^\d{10} 00000 n \n$/);
    const offset = Number(entry.slice(0, 10));
    const head = `${id} 0 obj\n`;
    expect(text.slice(offset, offset + head.length)).toBe(head);
    const bodyAt = offset + head.length;
    const streamAt = text.indexOf('stream\n', bodyAt);
    const endAt = text.indexOf('\nendobj\n', bodyAt);
    if (streamAt < 0 || streamAt > endAt) {
      objects.set(id, { dict: text.slice(bodyAt, endAt) });
      continue;
    }
    const dict = text.slice(bodyAt, streamAt);
    const length = Number(/\/Length (\d+)/.exec(dict)![1]);
    const start = streamAt + 'stream\n'.length;
    const after = start + length;
    expect(text.slice(after, after + 18)).toBe('\nendstream\nendobj\n');
    objects.set(id, { dict, stream: file.subarray(start, after) });
  }
  return objects;
}

async function written(pages: IPixelPage[], box: typeof LETTER) {
  async function* source() {
    yield* pages;
  }
  const blob = await writeImagePdf(source(), box);
  expect(blob.type).toBe('application/pdf');
  return readPdf(Buffer.from(await blob.arrayBuffer()));
}

describe('writeImagePdf', () => {
  it.each([
    ['one Letter page', LETTER, [pixelPage(7, 5, 1)]],
    ['two A4 pages', A4, [pixelPage(3, 4, 1), pixelPage(5, 2, 2)]],
    [
      'three Letter pages',
      LETTER,
      [pixelPage(1, 1, 1), pixelPage(9, 3, 2), pixelPage(4, 6, 3)],
    ],
  ])('holds %s losslessly, in order', async (_name, box, pages) => {
    const objects = await written(pages, box);
    const ref = (dict: string, key: string) =>
      objects.get(Number(new RegExp(`${key} (\\d+) 0 R`).exec(dict)![1]))!;

    const tree = ref(objects.get(1)!.dict, '/Pages').dict;
    expect(tree).toContain(`/Type /Pages /Count ${pages.length} `);
    const kids = Array.from(
      /\/Kids \[(.*)\]/.exec(tree)![1].matchAll(/(\d+) 0 R/g),
      (match) => objects.get(Number(match[1]))!.dict,
    );
    expect(kids).toHaveLength(pages.length);

    kids.forEach((page, index) => {
      const { width, height } = pages[index];
      expect(page).toContain('/Type /Page /Parent 2 0 R');
      expect(page).toContain(`/MediaBox [0 0 ${box.width} ${box.height}]`);
      expect(ref(page, '/Contents').stream!.toString('latin1')).toBe(
        `q ${box.width} 0 0 ${box.height} 0 0 cm /Im0 Do Q`,
      );
      const image = ref(page, '/Im0');
      expect(image.dict).toContain(
        `/Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
      );
      // Unfiltered samples: nothing for a reader to undo but the deflate.
      expect(image.dict).not.toContain('/DecodeParms');
      expect(inflateSync(image.stream!).equals(rgbOf(pages[index]))).toBe(true);
    });
  });

  it('asks for a page only after the one before it is compressed', async () => {
    const events: string[] = [];
    async function* source() {
      for (const seed of [1, 2]) {
        const page = pixelPage(2, 2, seed);
        events.push(`draw ${seed}`);
        yield page;
        // The same buffer may be reused as soon as the writer asks again.
        page.data.fill(0);
        events.push(`release ${seed}`);
      }
    }
    const blob = await writeImagePdf(source(), LETTER);
    expect(events).toEqual(['draw 1', 'release 1', 'draw 2', 'release 2']);
    const images = Array.from(
      readPdf(Buffer.from(await blob.arrayBuffer())).values(),
    ).filter((object) => object.dict.includes('/Subtype /Image'));
    images.forEach((image, index) => {
      expect(
        inflateSync(image.stream!).equals(rgbOf(pixelPage(2, 2, index + 1))),
      ).toBe(true);
    });
    expect(images).toHaveLength(2);
  });
});
