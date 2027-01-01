export const DEMO_BATTLE_ID = 'demo';
/** The sandbox battle. Always this id: there is only one at a time. */
export const SANDBOX_BATTLE_ID = 'sandbox';
/** Never saved, published, replayed from storage or counted. Opening it again starts afresh. */
export const isUnsavedBattle = (id: string | null | undefined): boolean =>
  id === DEMO_BATTLE_ID || id === SANDBOX_BATTLE_ID;
