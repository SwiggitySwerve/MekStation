/** The battle engine and what surrounds it, fetched when a battle starts. */
export async function loadBattle() {
  try {
    return await import('./useQuickGameStore.battle');
  } catch {
    throw new Error(
      'The battle could not be loaded. Check the connection to MekStation and try again.',
    );
  }
}
