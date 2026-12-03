import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthStateController, type AuthState } from '../auth/authStateController';
import { AuthContext, type AuthContextValue } from './authContextInstance';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [controller] = useState(() => new AuthStateController());
  const [authState, setAuthState] = useState<AuthState>(() => controller.getState());

  useEffect(() => {
    const unsubscribe = controller.subscribe(setAuthState);
    void controller.restoreSession();
    return () => {
      unsubscribe();
    };
  }, [controller]);

  const restoreSession = useCallback(() => {
    return controller.restoreSession();
  }, [controller]);

  const login = useCallback(
    (username: string, password: string) => {
      return controller.login(username, password);
    },
    [controller]
  );

  const logout = useCallback(() => {
    return controller.logout();
  }, [controller]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...authState,
      restoreSession,
      login,
      logout,
    }),
    [authState, restoreSession, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
