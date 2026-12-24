/**
 * A PDF writer for pages that are each one lossless image: the printed record
 * sheets. No text, fonts or vector drawing.
 */

/** One raster page: RGBA bytes by row from the top, as `getImageData` gives. */
export interface IPixelPage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** A page's size in points (1/72 inch). */
export interface IPageBox {
  readonly width: number;
  readonly height: number;
}

/** The page's RGB bytes: the pages are opaque, so alpha is dropped. */
function rgbOf({ width, height, data }: IPixelPage): Uint8Array<ArrayBuffer> {
  const rgb = new Uint8Array(width * height * 3);
  for (let from = 0, to = 0; to < rgb.length; from += 4) {
    rgb[to++] = data[from];
    rgb[to++] = data[from + 1];
    rgb[to++] = data[from + 2];
  }
  return rgb;
}

/** zlib-wraps the bytes, which is what PDF's FlateDecode reads. */
function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Blob> {
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate')),
  ).blob();
}

/**
 * Builds a PDF with one `box`-sized page per raster, the image filling it.
 * Each page is compressed before the next is asked for, so only one page of
 * raw pixels is held at a time.
 */
export async function writeImagePdf(
  pages: AsyncIterable<IPixelPage>,
  box: IPageBox,
): Promise<Blob> {
  const images: { width: number; height: number; data: Blob }[] = [];
  for await (const page of pages) {
    const { width, height } = page;
    images.push({ width, height, data: await deflate(rgbOf(page)) });
  }

  // Object 1 is the catalog and 2 the page tree; then each page takes three:
  // the page itself, its drawing commands and its image.
  const pageId = (index: number) => 3 + index * 3;
  const draw = `q ${box.width} 0 0 ${box.height} 0 0 cm /Im0 Do Q`;
  const kids = images.map((_, index) => `${pageId(index)} 0 R`).join(' ');
  const objects: BlobPart[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    [`<< /Type /Pages /Count ${images.length} /Kids [${kids}] >>`],
    ...images.flatMap(({ width, height, data }, index) => [
      [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${box.width} ${box.height}] /Resources << /XObject << /Im0 ${pageId(index) + 2} 0 R >> >> /Contents ${pageId(index) + 1} 0 R >>`,
      ],
      [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
      [
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.size} >>\nstream\n`,
        data,
        '\nendstream',
      ],
    ]),
  ];

  // The second line's non-ASCII comment marks the file as binary.
  const parts: BlobPart[] = ['%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n'];
  // The cross-reference table holds byte offsets, so sizes come from Blobs.
  let size = new Blob(parts).size;
  const xref = objects.map((body, index) => {
    const object = new Blob([`${index + 1} 0 obj\n`, ...body, '\nendobj\n']);
    const entry = `${String(size).padStart(10, '0')} 00000 n \n`;
    parts.push(object);
    size += object.size;
    return entry;
  });
  const count = objects.length + 1;
  parts.push(
    `xref\n0 ${count}\n0000000000 65535 f \n${xref.join('')}`,
    `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`,
  );
  return new Blob(parts, { type: 'application/pdf' });
}
