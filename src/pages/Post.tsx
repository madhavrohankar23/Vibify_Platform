import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import AppLayout from '@/components/layout/AppLayout';
import PostCard from '@/components/feed/PostCard';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import type { ComponentProps } from 'react';
import { formatDistanceToNow } from 'date-fns';
const Post = () => {
  const { id } = useParams(), { user } = useAuth(), navigate = useNavigate();
  const [post, setPost] = useState<ComponentProps<typeof PostCard>['post'] | null>(null), [loading, setLoading] = useState(true);
  useEffect(() => { let active = true; const load = async () => {
    const { data: p } = await api.from('posts').select('*').eq('id', id).single();
    if (!p || !user) { if (active) { setPost(null); setLoading(false); } return; }
    const [author, likes, comments, mine, saved] = await Promise.all([api.from('profiles').select('*').eq('user_id', p.user_id).single(), api.from('likes').select('id', { count: 'exact', head: true }).eq('post_id', id), api.from('comments').select('id', { count: 'exact', head: true }).eq('post_id', id), api.from('likes').select('id').eq('post_id', id).eq('user_id', user.id).maybeSingle(), api.from('saved_posts').select('id').eq('post_id', id).eq('user_id', user.id).maybeSingle()]);
    if (active) { setPost({ id: p.id, userId: p.user_id, username: author.data?.username || 'Viber', userAvatar: author.data?.avatar_url || '', imageUrl: p.image_url, caption: p.caption || '', location: p.location || undefined, likesCount: likes.count || 0, commentsCount: comments.count || 0, isLiked: !!mine.data, isSaved: !!saved.data, timestamp: formatDistanceToNow(new Date(p.created_at), { addSuffix: true }) }); setLoading(false); }
  }; void load(); const listener = (e: Event) => { if (['resync', 'posts'].includes((e as CustomEvent).detail)) void load(); }; window.addEventListener('vibify:changed', listener); return () => { active = false; window.removeEventListener('vibify:changed', listener); }; }, [id, user]);
  return <AppLayout><div className="max-w-xl mx-auto">{loading ? <p role="status">Loading post…</p> : post ? <PostCard post={post} onDelete={() => navigate('/')} /> : <p className="floating-card-static p-8 text-center">This post is no longer available or is private.</p>}</div></AppLayout>;
};
export default Post;

