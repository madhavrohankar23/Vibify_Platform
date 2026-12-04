import { request } from './api';
export async function signInWithGoogle() {
  try { const { url } = await request<{ url: string }>('/api/auth/google'); window.location.assign(url); return { error: null }; }
  catch (error) { return { error: error instanceof Error ? error : new Error('Google sign-in failed') }; }
}
