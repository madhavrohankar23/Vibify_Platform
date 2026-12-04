import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { request } from '@/lib/api';
import { toast } from 'sonner';
export default function ResetPassword() {
  const [params] = useSearchParams(); const token = params.get('token');
  const [value, setValue] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true);
    try { const result = await request<{ message: string }>(`/api/auth/${token ? 'reset-password' : 'forgot-password'}`, { method: 'POST', body: JSON.stringify(token ? { token, password: value } : { email: value }) }); toast.success(result.message); setValue(''); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Recovery failed'); } finally { setBusy(false); }
  };
  return <div className="min-h-screen flex items-center justify-center px-4"><form onSubmit={submit} className="floating-card-static p-8 w-full max-w-md space-y-5"><h1 className="text-xl font-semibold">{token ? 'Set a new password' : 'Recover your account'}</h1><p className="text-sm text-muted-foreground">{token ? 'Choose a password with at least 10 characters.' : 'Enter your verified email address to request a one-time recovery link.'}</p><input required type={token ? 'password' : 'email'} minLength={token ? 10 : undefined} maxLength={token ? 72 : 254} value={value} onChange={event => setValue(event.target.value)} placeholder={token ? 'New password' : 'Email address'} className="w-full rounded-xl bg-accent px-4 py-3" /><button disabled={busy} className="btn-primary-glass w-full rounded-xl px-4 py-3">{busy ? 'Please wait…' : token ? 'Update password' : 'Send recovery link'}</button><Link to="/login" className="block text-sm text-primary text-center">Back to sign in</Link></form></div>;
}
