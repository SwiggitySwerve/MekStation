export interface IGenerationOptions {
  readonly playerEdge: 'north' | 'south' | 'random';
}

export const DEFAULT_GENERATION_OPTIONS: IGenerationOptions = {
  playerEdge: 'north',
};
