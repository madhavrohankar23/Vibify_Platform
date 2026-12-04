import { useState, useEffect, useCallback } from 'react';
import { api, request } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import type { Rows } from '@/lib/records';
export type Story = Rows['stories'];
export interface StoryGroup { user_id: string; username: string; avatar_url: string | null; display_name: string; stories: Story[]; hasUnviewed: boolean }
export const useStories = () => {
  const { user } = useAuth();
  const [storyGroups, setGroups] = useState<StoryGroup[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const fetchStories = useCallback(async () => {
    if (!user) return;
    try { const data = await request<{ groups: StoryGroup[] }>('/api/v2/stories'); setGroups(data.groups); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Stories unavailable'); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => {
    void fetchStories(); const timer = setInterval(fetchStories, 15000);
    const listener = (e: Event) => { if (['stories', 'resync', 'story_views'].includes((e as CustomEvent).detail)) void fetchStories(); };
    window.addEventListener('vibify:changed', listener);
    return () => { clearInterval(timer); window.removeEventListener('vibify:changed', listener); };
  }, [fetchStories]);
  const uploadStory = async (file: File | null, caption?: string, visibility: 'public' | 'followers' = 'public') => {
    if (!user) return { error: 'Please sign in' };
    let image_url: string | undefined;
    if (file) {
      const path = `${user.id}/${crypto.randomUUID()}`;
      const upload = await api.storage.from('stories').upload(path, file);
      if (upload.error) return { error: upload.error.message };
      image_url = api.storage.from('stories').getPublicUrl(path).data.publicUrl;
    }
    const result = await api.from('stories').insert({ user_id: user.id, image_url, caption: caption || null, media_type: file ? file.type.startsWith('video/') ? 'video' : 'image' : 'text', visibility });
    if (!result.error) await fetchStories();
    return { error: result.error?.message || null };
  };
  return { storyGroups, ownStories: storyGroups.find(g => g.user_id === user?.id)?.stories || [], loading, error, uploadStory, refetch: fetchStories };
};
