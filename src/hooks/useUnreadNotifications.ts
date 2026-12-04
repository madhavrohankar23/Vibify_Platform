import { useEffect, useState, useCallback } from 'react';
import { api, request } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
export const useUnreadNotifications = () => {
  const { user } = useAuth();
  const [hasUnread, setHasUnread] = useState(false);
  const checkUnread = useCallback(async () => { if (!user) return; try { const [result, pending] = await Promise.all([request<{ unread: number }>('/api/v2/notifications'), api.from('vibe_requests').select('id', { count: 'exact', head: true }).eq('to_user_id', user.id).eq('status', 'pending')]); setHasUnread(result.unread > 0 || (pending.count || 0) > 0); } catch { /* Authentication state owns expiry. */ } }, [user]);
  useEffect(() => { void checkUnread(); if (!user) return; const channel = api.channel('notification-all').on('change', { event: '*', table: 'notifications' }, () => void checkUnread()).on('change', { event: '*', table: 'vibe_requests' }, () => void checkUnread()).subscribe(); return () => api.removeChannel(channel); }, [user, checkUnread]);
  const markAsRead = useCallback(async () => { if (!user) return; await request('/api/v2/notifications/read', { method: 'POST', body: '{}' }); setHasUnread(false); }, [user]);
  return { hasUnread, markAsRead, checkUnread };
};
