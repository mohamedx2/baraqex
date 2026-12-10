import { createContext } from 'baraqex';

export interface ThemeValue {
  appName: string;
  accent: string;
}

export const Theme = createContext<ThemeValue>({ appName: 'App', accent: '#555' });
