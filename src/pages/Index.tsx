import type { Rows } from '@/lib/records';
import { useState, useEffect } from "react";
import Stories from "@/components/feed/Stories";
import PostCard from "@/components/feed/PostCard";
import SuggestedUsers from "@/components/feed/SuggestedUsers";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { formatDistanceToNow } from "date-fns";
import { Users } from "lucide-react";
import AppLayout from "@/components/layout/AppLayout";

const Index = () => {
  const { user } = useAuth();
  const [feedPosts, setFeedPosts] = useState<React.ComponentProps<typeof PostCard>['post'][]>([]);
  const [loading, setLoading] = useState(true);
  const [vibersCount, setVibersCount] = useState<number>(0);

  useEffect(() => {
    const fetchCount = async () => {
      const { count } = await api
        .from("profiles")
        .select("id", { count: "exact", head: true });
      setVibersCount(count || 0);
    };
    fetchCount();
    const channel = api
      .channel("vibers-count")
      .on("change", { event: "INSERT", schema: "public", table: "profiles" }, () => {
        fetchCount();
      })
      .subscribe();
    return () => { api.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!user) return;
    const fetchFeed = async () => {
      const [postsRes, vibeRes] = await Promise.all([
        api.from("posts").select("*").order("created_at", { ascending: false }).limit(50),
        api.from("vibe_requests").select("from_user_id, to_user_id, status").or(`from_user_id.eq.${user.id},to_user_id.eq.${user.id}`).eq("status", "accepted"),
      ]);
      const postsData = postsRes.data;
      if (!postsData || postsData.length === 0) { setFeedPosts([]); setLoading(false); return; }
      const vibeAcceptedIds = new Set<string>();
      vibeRes.data?.forEach((v) => {
        vibeAcceptedIds.add(v.from_user_id === user.id ? v.to_user_id : v.from_user_id);
      });
      const userIds = [...new Set(postsData.map((p) => p.user_id))];
      const postIds = postsData.map((p) => p.id);
      const [profilesRes, userLikesRes, likeCountsRes] = await Promise.all([
        api.from("profiles").select("*").in("user_id", userIds),
        api.from("likes").select("post_id").eq("user_id", user.id).in("post_id", postIds),
        api.from("likes").select("post_id").in("post_id", postIds),
      ]);
      const profileMap: Record<string, Rows['profiles']> = {};
      profilesRes.data?.forEach((p) => { profileMap[p.user_id] = p; });
      const likedSet = new Set(userLikesRes.data?.map((l) => l.post_id) || []);
      const likeCountMap: Record<string, number> = {};
      likeCountsRes.data?.forEach((l) => { likeCountMap[l.post_id] = (likeCountMap[l.post_id] || 0) + 1; });
      const visiblePosts = postsData.filter((p) => {
        if (p.user_id === user.id) return true;
        const prof = profileMap[p.user_id];
        if (!prof?.is_private) return true;
        return vibeAcceptedIds.has(p.user_id);
      });
      const formatted = visiblePosts.map((p) => {
        const prof = profileMap[p.user_id];
        return {
          id: p.id,
          userId: p.user_id,
          username: prof?.username || "unknown",
          userAvatar: prof?.avatar_url || `https://ui-avatars.com/api/?name=${prof?.username || "U"}&background=random&size=48`,
          imageUrl: p.image_url,
          caption: p.caption || "",
          location: p.location || "",
          likesCount: likeCountMap[p.id] || 0,
          commentsCount: 0,
          isLiked: likedSet.has(p.id),
          isSaved: false,
          timestamp: formatDistanceToNow(new Date(p.created_at), { addSuffix: true }),
        };
      });
      setFeedPosts(formatted);
      setLoading(false);
    };
    fetchFeed();
    const refresh = (event: Event) => { if (['posts', 'vibe_requests', 'resync'].includes((event as CustomEvent).detail)) void fetchFeed(); };
    window.addEventListener('vibify:changed', refresh);
    return () => window.removeEventListener('vibify:changed', refresh);
  }, [user]);

  return (
    <AppLayout><div className="flex gap-8">
      {/* Main canvas area */}
      <div className="flex-1 min-w-0">
        {/* Stories bar */}
        <Stories />

        {/* Vibers count pill */}
        <div className="floating-card-static py-3 px-5 mb-6 flex items-center justify-center gap-3">
          <div className="p-2 rounded-full bg-primary/10">
            <Users className="w-4 h-4 text-primary" />
          </div>
          <div className="text-center">
            <span className="text-xl font-bold bg-gradient-to-r from-primary to-amber-300 bg-clip-text text-transparent">
              {vibersCount.toLocaleString()}
            </span>
            <p className="text-[10px] text-muted-foreground">Vibers on Vibify</p>
          </div>
        </div>

        {/* Feed: Masonry Canvas */}
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : feedPosts.length === 0 ? (
          <div className="floating-card-static text-center py-16 px-6">
            <p className="text-lg font-light mb-2">Welcome to Vibify</p>
            <p className="text-sm text-muted-foreground">Follow Fella's and Turn Moments into Vibes.</p>
          </div>
        ) : (
          <div className="masonry-feed">
            {feedPosts.map((post, i) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        )}
      </div>

      {/* Suggested users sidebar */}
      <SuggestedUsers />
    </div></AppLayout>
  );
};

export default Index;
