export interface IEquipmentLoadResult {
  readonly success: boolean;
  readonly itemsLoaded: number;
  readonly errors: string[];
  readonly warnings: string[];
}

export interface IEquipmentIndexData {
  files?: {
    weapons?: Record<string, string>;
    ammunition?: Record<string, string>;
    electronics?: Record<string, string>;
    miscellaneous?: Record<string, string>;
  };
}
