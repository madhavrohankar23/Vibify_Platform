import type { Rows } from '@/lib/records';
import { useState, useEffect } from "react";
import AppLayout from "@/components/layout/AppLayout";
import { Heart, MessageCircle, Send, Bookmark, MoreHorizontal, Music } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from '@/contexts/AuthContext';

const Reels = () => {
  const { user } = useAuth();
  const [reelsData, setReelsData] = useState<{id: string; imageUrl: string; caption: string; username: string; userAvatar: string; likes: number; audioName: string}[]>([]);
  const [likedReels, setLikedReels] = useState<Set<string>>(new Set());
  const [savedReels, setSavedReels] = useState<Set<string>>(new Set());

  useEffect(() => {
    const fetchReels = async () => {
      if (!user) return;
      const [likes, saved] = await Promise.all([api.from('likes').select('post_id').eq('user_id', user.id), api.from('saved_posts').select('post_id').eq('user_id', user.id)]);
      setLikedReels(new Set(likes.data?.map(row => row.post_id) || []));
      setSavedReels(new Set(saved.data?.map(row => row.post_id) || []));
      const { data: posts } = await api
        .from("posts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20);
      if (!posts || posts.length === 0) { setReelsData([]); return; }

      const userIds = [...new Set(posts.map((p) => p.user_id))];
      const { data: profiles } = await api.from("profiles").select("*").in("user_id", userIds);
      const profileMap: Record<string, Rows['profiles']> = {};
      profiles?.forEach((p) => { profileMap[p.user_id] = p; });

      setReelsData(posts.map((p) => ({
        id: p.id,
        imageUrl: p.image_url,
        caption: p.caption || "",
        username: profileMap[p.user_id]?.username || "unknown",
        userAvatar: profileMap[p.user_id]?.avatar_url || `https://ui-avatars.com/api/?name=U&background=random&size=48`,
        likes: 0,
        audioName: `Original Audio - ${profileMap[p.user_id]?.username || "unknown"}`,
      })));
    };
    fetchReels();
  }, [user]);

  const toggleLike = async (id: string) => {
    if (!user) return;
    const result = likedReels.has(id) ? await api.from('likes').delete().eq('user_id', user.id).eq('post_id', id) : await api.from('likes').insert({ user_id: user.id, post_id: id });
    if (result.error) return;
    setLikedReels((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const toggleSaved = async (id: string) => {
    if (!user) return;
    const result = savedReels.has(id) ? await api.from('saved_posts').delete().eq('user_id', user.id).eq('post_id', id) : await api.from('saved_posts').insert({ user_id: user.id, post_id: id });
    if (!result.error) setSavedReels(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };

  if (reelsData.length === 0) {
    return (
      <AppLayout>
        <div className="h-screen flex items-center justify-center">
          <div className="text-center glass-panel rounded-2xl p-10">
            <p className="text-lg font-light mb-2">No reels yet</p>
            <p className="text-sm text-muted-foreground">When people share posts, they'll appear as reels here.</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout hideHeader>
      <div className="h-screen snap-y snap-mandatory overflow-y-scroll">
        {reelsData.map((reel) => (
          <div key={reel.id} className="h-screen snap-start relative flex items-end">
            <div className="absolute inset-0">
              <img src={reel.imageUrl} alt="" className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/30" />
            </div>
            <div className="relative z-10 w-full flex items-end pb-20 md:pb-6 px-4">
              <div className="flex-1 text-white mr-12">
                <div className="flex items-center gap-2 mb-3">
                  <img src={reel.userAvatar} alt="" className="w-8 h-8 rounded-full object-cover ring-2 ring-primary/50 glow-amber-sm" />
                  <span className="text-sm font-semibold">{reel.username}</span>
                </div>
                <p className="text-sm mb-2 line-clamp-2">{reel.caption}</p>
                <div className="flex items-center gap-2 text-xs opacity-70">
                  <Music className="w-3 h-3" />
                  <span className="truncate max-w-[200px]">{reel.audioName}</span>
                </div>
              </div>
              <div className="flex flex-col items-center gap-5 text-white">
                <button onClick={() => toggleLike(reel.id)} className="flex flex-col items-center icon-glow transition-all duration-300">
                  <Heart className="w-7 h-7" fill={likedReels.has(reel.id) ? "hsl(36, 100%, 55%)" : "none"} stroke={likedReels.has(reel.id) ? "hsl(36, 100%, 55%)" : "white"} />
                </button>
                <button className="icon-glow transition-all duration-300"><MessageCircle className="w-7 h-7" /></button>
                <button className="icon-glow transition-all duration-300"><Send className="w-7 h-7" /></button>
                <button className="icon-glow transition-all duration-300" onClick={() => toggleSaved(reel.id)}>
                  <Bookmark className="w-7 h-7" fill={savedReels.has(reel.id) ? "white" : "none"} />
                </button>
                <button className="icon-glow transition-all duration-300"><MoreHorizontal className="w-7 h-7" /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </AppLayout>
  );
};

export default Reels;
