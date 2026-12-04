import { useContext } from 'react';
import { ThemeContext, type ThemeContextValue } from './themeContextInstance';

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
