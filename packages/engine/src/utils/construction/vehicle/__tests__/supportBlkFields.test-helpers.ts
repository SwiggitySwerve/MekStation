import { BlkParserService } from '@/services/conversion/BlkParserService';

/** Parses a BLK built from tag/value pairs; undefined values omit the tag. */
export function parseBlkDoc(
  fields: Readonly<Record<string, string | undefined>>,
) {
  const text = Object.entries(fields)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
  const res = new BlkParserService().parse(text);
  if (!res.success) {
    throw new Error(`BLK parse failed: ${res.error.errors.join('; ')}`);
  }
  return res.data.document;
}
