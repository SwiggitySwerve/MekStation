import React, { createContext } from 'react';

interface CustomizerToolbarLayout {
  target: HTMLElement | null;
  requestLoadout: () => void;
}

export const CustomizerToolbarContext =
  createContext<CustomizerToolbarLayout | null>(null);
