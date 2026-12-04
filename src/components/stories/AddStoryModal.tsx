import { useState, useRef, useEffect } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ImageIcon, Type } from 'lucide-react';
import { useStories } from '@/hooks/useStories';
import { toast } from 'sonner';
const AddStoryModal = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [file, setFile] = useState<File | null>(null), [preview, setPreview] = useState(''), [text, setText] = useState(false), [caption, setCaption] = useState(''), [busy, setBusy] = useState(false), [visibility, setVisibility] = useState<'public' | 'followers'>('public');
  const input = useRef<HTMLInputElement>(null), { uploadStory } = useStories();
  useEffect(() => { if (!file) { setPreview(''); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  const close = () => { setFile(null); setText(false); setCaption(''); onClose(); };
  const share = async () => { setBusy(true); try { const { error } = await uploadStory(file, caption, visibility); if (error) toast.error(error); else { toast.success('Story shared! 🔥'); close(); } } finally { setBusy(false); } };
  return <Dialog open={open} onOpenChange={value => { if (!value && !busy) close(); }}><DialogContent aria-describedby={undefined} className="sm:max-w-[420px] rounded-2xl glass-panel-heavy">
    <DialogTitle>Add to Story</DialogTitle><p className="text-sm text-muted-foreground">Share a moment. It disappears after 24 hours.</p>
    <div className="flex gap-2"><button className="rounded-xl bg-accent p-3 flex gap-2 text-sm" onClick={() => input.current?.click()}><ImageIcon size={18} />Select Photo or Video</button><button className="rounded-xl bg-accent p-3 flex gap-2 text-sm" onClick={() => { setFile(null); setText(true); }}><Type size={18} />Text</button></div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" className="hidden" onChange={e => { const selected = e.target.files?.[0]; if (!selected) return; if (selected.size > 20 * 1024 * 1024) { toast.error('Choose a file under 20 MB'); return; } setFile(selected); setText(false); }} />
    {preview && (file?.type.startsWith('video/') ? <video src={preview} controls className="max-h-64 w-full rounded-xl bg-black" /> : <img src={preview} alt="Preview" className="max-h-64 w-full object-contain rounded-xl" />)}
    {(text || file) && <><textarea aria-label="Story caption" placeholder={text ? 'What’s your vibe?' : 'Add a caption...'} value={caption} onChange={e => setCaption(e.target.value)} maxLength={2000} className="bg-accent/40 rounded-xl p-3 min-h-24 outline-none" /><label className="text-sm flex items-center justify-between">Audience<select aria-label="Story audience" value={visibility} onChange={e => setVisibility(e.target.value as typeof visibility)} className="bg-card border rounded-lg p-2"><option value="public">Everyone who can view my profile</option><option value="followers">Followers</option></select></label><button className="btn-primary-glass rounded-xl p-3 font-semibold" disabled={busy || (!file && !caption.trim())} onClick={share}>{busy ? 'Sharing...' : 'Share'}</button></>}
  </DialogContent></Dialog>;
};
export default AddStoryModal;
