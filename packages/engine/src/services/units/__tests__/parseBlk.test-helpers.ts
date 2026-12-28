import { BlkParserService } from '@/services/conversion/BlkParserService';

const parser = new BlkParserService();

/** The parsed BLK document; throws the parser's errors when it refuses. */
export function parseBlkOrThrow(blk: string) {
  const parsed = parser.parse(blk);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}
