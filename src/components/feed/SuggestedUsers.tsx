import type { Rows } from '@/lib/records';
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/hooks/useProfile";
import { api, request } from "@/lib/api";
import type { DiscoveryPage } from '@/lib/social';

const SuggestedUsers = () => {
  const { user } = useAuth();
  const { profile } = useProfile();
  const [suggested, setSuggested] = useState<Rows['profiles'][]>([]);
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    api.from('follows').select('following_id').eq('follower_id', user.id).then(({data}) => setFollowingSet(new Set(data?.map(f => f.following_id) || [])));
    void request<DiscoveryPage>('/api/v2/match?type=people').then(data => setSuggested(data.entries.slice(0, 5).map(e => e.record))).catch(() => {});
  }, [user]);

  const toggleFollow = async (targetUserId: string) => {
    if (!user) return;
    const isFollowing = followingSet.has(targetUserId);
    if (isFollowing) {
      await api.from("follows").delete().eq("follower_id", user.id).eq("following_id", targetUserId);
      setFollowingSet((prev) => { const n = new Set(prev); n.delete(targetUserId); return n; });
    } else {
      await api.from("follows").insert({ follower_id: user.id, following_id: targetUserId });
      setFollowingSet((prev) => new Set(prev).add(targetUserId));
    }
  };

  const avatarUrl = profile?.avatar_url || `https://ui-avatars.com/api/?name=${profile?.username || 'U'}&background=random&size=48`;

  return (
    <div className="hidden lg:block w-[300px] shrink-0">
      {/* Current user card */}
      <div className="floating-card-static p-5 mb-5">
        <div className="flex items-center gap-3 mb-5">
          <Link to="/profile" className="active:scale-95 transition-transform duration-150">
            <img src={avatarUrl} alt="" className="w-11 h-11 rounded-full object-cover ring-2 ring-primary/30 glow-amber-sm hover:ring-primary/50 transition-all duration-250" />
          </Link>
          <div className="flex-1 min-w-0">
            <Link to="/profile" className="text-sm font-semibold block truncate text-foreground hover:text-primary transition-colors">{profile?.username}</Link>
            <span className="text-sm text-muted-foreground truncate block">{profile?.display_name}</span>
          </div>
        </div>

        {suggested.length > 0 && (
          <>
            <div className="flex items-center justify-between mb-3">
              <Link to="/explore?tab=match" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">VibeMatch · See all</Link>
            </div>
            <div className="flex flex-col gap-3">
              {suggested.map((u) => (
                <div key={u.user_id} className="flex items-center gap-3 group">
                  <Link to={`/profile/${u.username}`} className="active:scale-95 transition-transform duration-150">
                    <img src={u.avatar_url || `https://ui-avatars.com/api/?name=${u.username}&background=random&size=48`} alt=""
                      className="w-8 h-8 rounded-full object-cover ring-1 ring-border/30 group-hover:ring-primary/30 transition-all duration-250" />
                  </Link>
                  <div className="flex-1 min-w-0">
                    <Link to={`/profile/${u.username}`} className="text-sm font-semibold truncate block text-foreground hover:text-primary transition-colors">{u.username}</Link>
                    <span className="text-[10px] text-muted-foreground">Suggested</span>
                  </div>
                  <button onClick={() => toggleFollow(u.user_id)}
                    className={`text-xs font-semibold transition-all duration-250 active:scale-95 ${followingSet.has(u.user_id) ? "text-foreground" : "text-primary hover:opacity-80"}`}>
                    {followingSet.has(u.user_id) ? "Vibing" : "Vibe"}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="px-2 text-[10px] text-muted-foreground/30 leading-relaxed">
        <p>About · Help · Press · API · Privacy · Terms</p>
        <p className="mt-2">© 2026 Vibify</p>
      </div>
    </div>
  );
};

export default SuggestedUsers;
