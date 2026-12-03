import { createContext } from 'react';
import type { AuthState } from '../auth/authStateController';

export interface AuthContextValue extends AuthState {
  restoreSession: () => Promise<AuthState>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
