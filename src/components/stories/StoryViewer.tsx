import { useState, useEffect, useCallback, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Pause, Play, ChevronLeft, ChevronRight, Trash2, Eye } from 'lucide-react';
import type { StoryGroup } from '@/hooks/useStories';
import { api, request } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
interface Props { open: boolean; onClose: () => void; storyGroups: StoryGroup[]; initialGroupIndex: number }
type Activity = { count: number; views: { id: string; username: string }[]; reactions: { id: string; username: string; reaction: string }[]; replies: { id: string; username: string; text: string }[] };
const StoryViewer = ({ open, onClose, storyGroups, initialGroupIndex }: Props) => {
  const { user } = useAuth();
  const [groupIndex, setGroupIndex] = useState(initialGroupIndex), [storyIndex, setStoryIndex] = useState(0), [elapsed, setElapsed] = useState(0), [paused, setPaused] = useState(false), [hidden, setHidden] = useState(document.hidden), [reply, setReply] = useState(''), [focus, setFocus] = useState(false), [activity, setActivity] = useState<Activity | null>(null), [duration, setDuration] = useState(6000);
  const video = useRef<HTMLVideoElement>(null), complete = useRef(false);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const group = storyGroups[groupIndex], story = group?.stories[storyIndex], own = story?.user_id === user?.id;
  const storyId = story?.id;
  const next = useCallback(() => { if (storyIndex + 1 < (group?.stories.length || 0)) setStoryIndex(i => i + 1); else if (groupIndex + 1 < storyGroups.length) { setGroupIndex(i => i + 1); setStoryIndex(0); } else onClose(); }, [storyIndex, group, groupIndex, storyGroups.length, onClose]);
  const previous = useCallback(() => { if (storyIndex) setStoryIndex(i => i - 1); else if (groupIndex) { setGroupIndex(i => i - 1); setStoryIndex(storyGroups[groupIndex - 1].stories.length - 1); } }, [storyIndex, groupIndex, storyGroups]);
  useEffect(() => { if (open) { setGroupIndex(initialGroupIndex); setStoryIndex(0); } }, [open, initialGroupIndex]);
  useEffect(() => { const fn = () => setHidden(document.hidden); document.addEventListener('visibilitychange', fn); return () => document.removeEventListener('visibilitychange', fn); }, []);
  useEffect(() => {
    setElapsed(0); setPaused(false); setActivity(null); setReply(''); setDuration(6000); complete.current = false;
    if (open && storyId) void request(`/api/v2/stories/${storyId}/view`, { method: 'POST', body: '{}' }).then(() => window.dispatchEvent(new CustomEvent('vibify:changed', { detail: 'story_views' }))).catch(e => { toast.error(e.message); closeRef.current(); });
  }, [open, storyId]);
  const stopped = paused || hidden || focus || !!activity;
  useEffect(() => { if (!open || stopped) { video.current?.pause(); return; } void video.current?.play().catch(() => {}); const timer = setInterval(() => setElapsed(n => n + 100), 100); return () => clearInterval(timer); }, [open, stopped, story?.id]);
  useEffect(() => {
    if (!open || !story) return;
    if (+new Date(story.expires_at) <= Date.now()) { next(); return; }
    if (elapsed >= Math.max(4500, duration * .9) && !complete.current) { complete.current = true; void request(`/api/v2/stories/${story.id}/view`, { method: 'POST', body: JSON.stringify({ completed: true }) }).catch(() => {}); }
    if (elapsed >= duration) next();
  }, [elapsed, duration, story, open, next]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (focus || !open) return; if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') previous(); if (e.code === 'Space') { e.preventDefault(); setPaused(p => !p); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [focus, open, next, previous]);
  if (!group || !story) return null;
  const action = async (path: string, body: unknown) => { try { await request(`/api/v2/stories/${story.id}/${path}`, { method: 'POST', body: JSON.stringify(body) }); toast.success(path === 'reaction' ? 'Reaction sent' : 'Reply sent'); if (path === 'replies') setReply(''); } catch (e) { toast.error((e as Error).message); } };
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}><DialogContent aria-describedby={undefined} className="sm:max-w-[420px] h-[85vh] max-h-[780px] p-0 overflow-hidden rounded-2xl border-none bg-black text-white"><DialogTitle className="sr-only">Story</DialogTitle>
    <div className="relative h-full flex flex-col">
      <div className="absolute top-2 inset-x-3 z-20 flex gap-1">{group.stories.map((s, i) => <div key={s.id} className="h-0.5 flex-1 bg-white/30"><div className="h-full bg-white" style={{ width: i < storyIndex ? '100%' : i === storyIndex ? `${Math.min(100, elapsed / duration * 100)}%` : '0%' }} /></div>)}</div>
      <div className="absolute top-6 left-4 right-12 z-20 flex gap-3 items-center"><span className="font-semibold text-sm">{group.username}</span><button aria-label={paused ? 'Play story' : 'Pause story'} onClick={() => setPaused(p => !p)}>{paused ? <Play size={18} /> : <Pause size={18} />}</button></div>
      <div className="flex-1 min-h-0 flex items-center justify-center bg-gradient-to-br from-amber-900/50 to-violet-900/50" onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerCancel={() => setPaused(false)}>
        {story.media_type === 'text' ? <p className="p-10 text-2xl font-medium text-center whitespace-pre-wrap break-words">{story.caption}</p> : story.media_type === 'video' ? <video ref={video} src={story.image_url} autoPlay playsInline onLoadedMetadata={e => setDuration(Math.max(6000, Math.min(60000, e.currentTarget.duration * 1000)))} className="w-full h-full object-contain" /> : <img src={story.image_url} alt={story.caption || 'Story'} className="w-full h-full object-contain" />}
      </div>
      <button aria-label="Previous story" onClick={previous} className="absolute left-2 top-1/2 bg-black/30 rounded-full p-1"><ChevronLeft /></button><button aria-label="Next story" onClick={next} className="absolute right-2 top-1/2 bg-black/30 rounded-full p-1"><ChevronRight /></button>
      <div className="p-4 space-y-3 bg-black/80 z-10">{story.caption && story.media_type !== 'text' && <p className="text-sm max-h-20 overflow-auto whitespace-pre-wrap">{story.caption}</p>}
        {own ? <div className="flex justify-between"><button className="flex gap-2 text-sm" onClick={() => { void request<Activity>(`/api/v2/stories/${story.id}/activity`).then(setActivity).catch(e => toast.error(e.message)); }}><Eye size={18} />View activity</button><button aria-label="Delete story" onClick={async () => { const r = await api.from('stories').delete().eq('id', story.id); if (!r.error) onClose(); }}><Trash2 size={18} /></button></div> : <><div className="flex justify-evenly">{['💛', '🔥', '😂', '👏'].map(reaction => <button key={reaction} aria-label={`React ${reaction}`} className="text-xl" onClick={() => action('reaction', { reaction })}>{reaction}</button>)}</div><form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (reply.trim()) void action('replies', { text: reply.trim(), request_id: crypto.randomUUID() }); }}><input aria-label="Reply to story" placeholder="Send a reply..." className="bg-white/10 rounded-full px-4 py-2 text-sm min-w-0 flex-1" value={reply} maxLength={2000} onChange={e => setReply(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} /><button disabled={!reply.trim()} className="text-sm text-amber-300">Send</button></form></>}
      </div>
      {activity && <div className="absolute inset-x-0 bottom-0 z-30 max-h-[60%] overflow-auto bg-zinc-900 rounded-t-2xl p-5 space-y-3"><div className="flex justify-between"><h3>{activity.count} views</h3><button onClick={() => setActivity(null)}>Close activity</button></div>{activity.views.map(v => <p key={v.id} className="text-sm">{v.username} viewed your story</p>)}{activity.reactions.map(r => <p key={r.id}>{r.username} {r.reaction}</p>)}{activity.replies.map(r => <p key={r.id} className="text-sm"><b>{r.username}:</b> {r.text}</p>)}{!activity.count && <p className="text-sm text-white/60">Your story is ready for its first viewer.</p>}</div>}
    </div>
  </DialogContent></Dialog>;
};
export default StoryViewer;
