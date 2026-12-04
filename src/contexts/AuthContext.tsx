import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { request, type AuthUser } from '@/lib/api';
import { startLive, stopLive } from '@/lib/live';
interface AuthContextType {
  user: AuthUser | null; session: { user: AuthUser } | null; loading: boolean;
  signUp: (email: string, password: string, username: string, displayName: string) => Promise<{ error: string | null }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const userId = user?.id;
  useEffect(() => { if (userId) startLive(userId); else stopLive(); return stopLive; }, [userId]);
  useEffect(() => {
    const clear = () => setUser(null);
    window.addEventListener('vibify:unauthorized', clear);
    request<{ user: AuthUser }>('/api/auth/session').then(data => setUser(data.user)).catch(clear).finally(() => setLoading(false));
    return () => window.removeEventListener('vibify:unauthorized', clear);
  }, []);
  const authenticate = async (action: string, body: unknown) => {
    try { const result = await request<{ user: AuthUser }>(`/api/auth/${action}`, { method: 'POST', body: JSON.stringify(body) }); setUser(result.user); return { error: null }; }
    catch (error) { return { error: error instanceof Error ? error.message : 'Authentication failed' }; }
  };
  const signUp = (email: string, password: string, username: string, display_name: string) => authenticate('register', { email, password, username, display_name });
  const signIn = (email: string, password: string) => authenticate('login', { email, password });
  const signOut = async () => { await request('/api/auth/logout', { method: 'POST' }); setUser(null); };
  return <AuthContext.Provider value={{ user, session: user ? { user } : null, loading, signUp, signIn, signOut }}>{children}</AuthContext.Provider>;
};
export const useAuth = () => { const context = useContext(AuthContext); if (!context) throw new Error('useAuth must be used within AuthProvider'); return context; };
