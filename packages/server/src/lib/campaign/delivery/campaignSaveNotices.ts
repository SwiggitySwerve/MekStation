/**
 * A notification only asks the waiter to read SQLite again. Keep no campaign
 * data or cursor here. Next can bundle PUT and /changes in different graphs.
 */
type Wake = () => void;
const key = Symbol.for('mekstation.campaign.saveNotices');
type NoticeScope = typeof globalThis & { [key]?: Map<string, Set<Wake>> };
const waiting = ((globalThis as NoticeScope)[key] ??= new Map<
  string,
  Set<Wake>
>());

export function subscribeToCampaignSaves(id: string, wake: Wake): () => void {
  const group = waiting.get(id) ?? new Set<Wake>();
  group.add(wake);
  waiting.set(id, group);
  return () => {
    group.delete(wake);
    if (!group.size) waiting.delete(id);
  };
}

/** The writer calls this after its transaction has committed. */
export function announceCampaignSave(id: string): void {
  waiting.get(id)?.forEach((wake) => wake());
}
