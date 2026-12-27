import { IQuickGameState, IQuickGameActions } from '@/types/quickgame';

export type QuickGameStore = IQuickGameState & IQuickGameActions;

export const initialState: IQuickGameState = {
  game: null,
  isLoading: false,
  error: null,
  seedOverride: null,
};
