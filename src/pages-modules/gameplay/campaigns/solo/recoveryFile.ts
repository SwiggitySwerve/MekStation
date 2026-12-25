/**
 * The recovery file of a solo campaign. It holds the owner's sign-in, so
 * whoever has the file can play the campaign as its owner. It holds nothing
 * of the campaign itself, which stays on the server.
 */
import { z } from 'zod';

import { downloadTextFile } from '@/utils/downloadTextFile';

import { readSoloSignIn } from './soloClient';

const recoveryFileSchema = z.object({
  format: z.literal('mekstation-campaign-recovery'),
  version: z.literal(1),
  campaignId: z.string().min(1),
  campaignName: z.string(),
  signIn: z.string().min(1),
});
export type RecoveryFile = z.infer<typeof recoveryFileSchema>;

/** Asks the server for the owner's sign-in and saves it as a file. */
export async function saveRecoveryFile(
  campaignId: string,
  campaignName: string,
): Promise<void> {
  const signIn = await readSoloSignIn(campaignId);
  const file: RecoveryFile & { note: string } = {
    format: 'mekstation-campaign-recovery',
    version: 1,
    note: 'Whoever has this file can play this campaign as its owner. Keep it private.',
    campaignId,
    campaignName,
    signIn,
  };
  const name = campaignName
    .replace(/[^\p{L}\p{N}\-_ ]+/gu, '-')
    .replace(/^[\s-]+|[\s-]+$/g, '');
  downloadTextFile({
    content: JSON.stringify(file, null, 2) + '\n',
    filename: `${name || 'campaign'}-recovery.json`,
    mimeType: 'application/json',
  });
}

/** The recovery file in `text`, or undefined when it is something else. */
export function parseRecoveryFile(text: string): RecoveryFile | undefined {
  try {
    return recoveryFileSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}
