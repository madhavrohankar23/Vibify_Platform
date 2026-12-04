import type { Rows } from '@/lib/records';
import { useState, useRef, useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile, useProfileByUsername, useProfileStats, updateProfile, uploadAvatar } from "@/hooks/useProfile";
import { Settings, Grid3X3, Bookmark, Film, UserPlus, Camera, X, Lock, Globe, Shield } from "lucide-react";
import { api, request } from "@/lib/api";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useVibeRequestStatus, useCanViewProfile, sendVibeRequest } from "@/hooks/useVibeRequests";

const Profile = () => {
  const { username } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const ownProfile = useProfile(user?.id);
  const otherProfile = useProfileByUsername(username);
  const isOwnProfile = !username || (ownProfile.profile && ownProfile.profile.username === username);
  const profileData = isOwnProfile ? ownProfile : { profile: otherProfile.profile, loading: otherProfile.loading };
  const profile = profileData.profile;
  const stats = useProfileStats(profile?.user_id);
  const { status: vibeStatus, refetch: refetchVibe } = useVibeRequestStatus(profile?.user_id);
  const { canView } = useCanViewProfile(profile?.user_id, profile?.is_private);
  const [isFollowing, setIsFollowing] = useState(false);
  const [activeTab, setActiveTab] = useState<"posts" | "saved" | "reels">("posts");
  const [showEditModal, setShowEditModal] = useState(false);
  const [userPosts, setUserPosts] = useState<Rows['posts'][]>([]);
  const [sendingVibe, setSendingVibe] = useState(false);
  const viewedProfileId = profile?.user_id;
  useEffect(() => { if (viewedProfileId && !isOwnProfile && !document.hidden) void request('/api/v2/track', { method: 'POST', body: JSON.stringify({ type: 'profile_view', resource_id: viewedProfileId }) }).catch(() => {}); }, [viewedProfileId, isOwnProfile]);

  useEffect(() => {
    if (!user || !profile || isOwnProfile) return;
    api.from("follows").select("id").eq("follower_id", user.id).eq("following_id", profile.user_id).maybeSingle()
      .then(({ data }) => setIsFollowing(!!data));
  }, [user, profile, isOwnProfile]);

  useEffect(() => {
    if (!profile) return;
    if (!isOwnProfile && profile.is_private && !canView) { setUserPosts([]); return; }
    const refresh = async () => {
      if (activeTab === 'saved') {
        if (!isOwnProfile || !user) { setUserPosts([]); return; }
        const saved = await api.from('saved_posts').select('post_id').eq('user_id', user.id);
        const posts = await api.from('posts').select('*').in('id', (saved.data || []).map(s => s.post_id)).order('created_at', { ascending: false });
        setUserPosts(posts.data || []);
      } else { const posts = await api.from('posts').select('*').eq('user_id', profile.user_id).order('created_at', { ascending: false }); setUserPosts(posts.data || []); }
    };
    void refresh();
    const listener = (event: Event) => { if (['posts', 'saved_posts', 'resync'].includes((event as CustomEvent).detail)) void refresh(); };
    window.addEventListener('vibify:changed', listener);
    return () => window.removeEventListener('vibify:changed', listener);
  }, [profile, canView, isOwnProfile, activeTab, user]);

  const handleFollow = async () => {
    if (!user || !profile) return;
    if (isFollowing) {
      await api.from("follows").delete().eq("follower_id", user.id).eq("following_id", profile.user_id);
      setIsFollowing(false);
    } else {
      await api.from("follows").insert({ follower_id: user.id, following_id: profile.user_id });
      setIsFollowing(true);
    }
  };

  const handleVibeRequest = async () => {
    if (!profile) return;
    setSendingVibe(true);
    const { error } = await sendVibeRequest(profile.user_id);
    setSendingVibe(false);
    if (error) { toast.error(error); } else { toast.success("Vibe request sent!"); refetchVibe(); }
  };

  const formatCount = (n: number) => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `${Math.round(n / 1000)}K`;
    return n.toString();
  };

  if (profileData.loading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-96">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </AppLayout>
    );
  }

  if (!profile) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-96">
          <p className="text-muted-foreground">User not found</p>
        </div>
      </AppLayout>
    );
  }

  const showPrivateGate = !isOwnProfile && profile.is_private && !canView;

  return (
    <AppLayout>
      <div className="max-w-[900px] mx-auto ig-fade-in">
        {/* Floating Profile Card */}
        <div className="floating-card-static p-6 md:p-8 mb-6">
          <div className="flex gap-6 md:gap-12 items-start">
            {/* Avatar with glow */}
            <div className="shrink-0 relative">
              <div className="p-[3px] rounded-full bg-gradient-to-tr from-primary to-amber-300 glow-amber micro-glow-pulse">
                <img
                  src={profile.avatar_url || `https://ui-avatars.com/api/?name=${profile.username}&background=random&size=150`}
                  alt={profile.username}
                  className="w-20 h-20 md:w-[120px] md:h-[120px] rounded-full object-cover border-4 border-background"
                />
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-3 mb-4">
                <h1 className="text-xl font-semibold flex items-center gap-2">
                  {profile.username}
                  {profile.is_private && <Lock className="w-4 h-4 text-muted-foreground" />}
                </h1>
                {isOwnProfile ? (
                  <>
                    <button onClick={() => setShowEditModal(true)} className="btn-glass px-4 py-1.5 rounded-2xl text-xs font-semibold">Edit profile</button>
                    <Link to="/preferences" aria-label="Discovery preferences"><Settings className="w-5 h-5 icon-glow transition-all duration-250" /></Link>
                    <Link to="/pulse" className="text-xs text-primary">VibePulse</Link>
                  </>
                ) : (
                  <>
                    {profile.is_private && vibeStatus !== "accepted" ? (
                      <button onClick={handleVibeRequest} disabled={sendingVibe || vibeStatus === "pending"}
                        className={`px-5 py-1.5 rounded-2xl text-xs font-semibold transition-all duration-250 ${vibeStatus === "pending" ? "btn-glass opacity-60" : "btn-primary-glass text-primary-foreground"}`}>
                        {vibeStatus === "pending" ? "Vibe Requested" : "Send Vibe Request"}
                      </button>
                    ) : (
                      <button onClick={handleFollow}
                        className={`px-5 py-1.5 rounded-2xl text-xs font-semibold transition-all duration-250 ${isFollowing ? "btn-glass" : "btn-primary-glass text-primary-foreground"}`}>
                        {isFollowing ? "Vibing" : "Vibe"}
                      </button>
                    )}
                    <UserPlus className="w-5 h-5 icon-glow transition-all duration-250" />
                    <button className="text-xs text-muted-foreground" onClick={async () => { try { await request(`/api/v2/blocks/${profile.user_id}`, { method: 'POST', body: '{}' }); toast.success('Account blocked. Manage this in discovery preferences.'); navigate('/preferences'); } catch (e) { toast.error((e as Error).message); } }}>Block</button>
                  </>
                )}
              </div>

              {/* Stats as pill cards */}
              <div className="hidden md:flex gap-3 mb-4">
                {[
                  { label: "posts", value: stats.posts },
                  { label: "vibers", value: formatCount(stats.followers) },
                  { label: "vibing", value: formatCount(stats.following) },
                ].map((s) => (
                  <div key={s.label} className="glass-panel rounded-2xl px-4 py-2 text-center">
                    <p className="text-sm font-bold">{s.value}</p>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{s.label}</p>
                  </div>
                ))}
              </div>

              <div className="hidden md:block">
                <p className="text-sm font-semibold">{profile.display_name}</p>
                <p className="text-sm whitespace-pre-line text-muted-foreground">{profile.bio}</p>
                {profile.website && (
                  <a href={`https://${profile.website}`} className="text-sm text-primary font-semibold hover:opacity-80 transition-opacity" target="_blank" rel="noopener">{profile.website}</a>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bio - mobile */}
        <div className="md:hidden floating-card-static p-4 mb-4">
          <p className="text-sm font-semibold">{profile.display_name}</p>
          <p className="text-sm whitespace-pre-line text-muted-foreground">{profile.bio}</p>
          {profile.website && (
            <a href={`https://${profile.website}`} className="text-sm text-primary font-semibold" target="_blank" rel="noopener">{profile.website}</a>
          )}
        </div>

        {/* Stats - mobile */}
        <div className="flex md:hidden gap-3 mb-4">
          {[
            { label: "posts", value: stats.posts },
            { label: "vibers", value: formatCount(stats.followers) },
            { label: "vibing", value: formatCount(stats.following) },
          ].map((s) => (
            <div key={s.label} className="flex-1 floating-card-static py-3 text-center">
              <p className="text-sm font-bold">{s.value}</p>
              <p className="text-[10px] text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Private Profile Gate */}
        {showPrivateGate ? (
          <div className="floating-card-static flex flex-col items-center justify-center py-16 text-center">
            <Shield className="w-16 h-16 text-muted-foreground mb-4" strokeWidth={1} />
            <h2 className="text-2xl font-light mb-2">This Account is Private</h2>
            <p className="text-sm text-muted-foreground">Send a Vibe Request to see their posts and interact with them.</p>
          </div>
        ) : (
          <>
            {/* Glass tab buttons */}
            <div className="flex gap-2 mb-6">
              {[
                { key: "posts" as const, icon: Grid3X3, label: "Posts" },
                { key: "reels" as const, icon: Film, label: "Reels" },
                { key: "saved" as const, icon: Bookmark, label: "Saved" },
              ].map((tab) => (
                <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-xs font-medium transition-all duration-250 active:scale-95 ${
                    activeTab === tab.key ? "floating-card-static text-primary shadow-[0_0_15px_hsl(36_100%_55%/0.15)]" : "glass-panel hover:bg-accent/60 text-muted-foreground"
                  }`}>
                  <tab.icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* Grid as floating cards */}
            {userPosts.length === 0 ? (
              <div className="floating-card-static flex flex-col items-center justify-center py-16 text-center">
                <Camera className="w-16 h-16 text-muted-foreground mb-4" strokeWidth={1} />
                <h2 className="text-2xl font-light mb-2">{isOwnProfile ? "Share Photos" : "No Posts Yet"}</h2>
                <p className="text-sm text-muted-foreground">{isOwnProfile ? "When you share photos, they will appear on your profile." : "When this user shares photos, they will appear here."}</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3 mb-8">
                {userPosts.map((post) => (
                  <button key={post.id} onClick={() => navigate(`/post/${post.id}`)} className="aspect-square group relative overflow-hidden rounded-2xl floating-card">
                    <img src={post.image_url} alt="" className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500" loading="lazy" />
                    <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-250 bg-gradient-to-t from-black/40 to-transparent" />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {showEditModal && profile && (
        <EditProfileModal profile={profile} onClose={() => { setShowEditModal(false); ownProfile.refetch(); }} />
      )}
    </AppLayout>
  );
};

const EditProfileModal = ({ profile, onClose }: { profile: import('@/hooks/useProfile').Profile; onClose: () => void }) => {
  const { user } = useAuth();
  const [displayName, setDisplayName] = useState(profile.display_name || "");
  const [bio, setBio] = useState(profile.bio || "");
  const [website, setWebsite] = useState(profile.website || "");
  const [uname, setUname] = useState(profile.username || "");
  const [isPrivate, setIsPrivate] = useState(profile.is_private || false);
  const [saving, setSaving] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState(profile.avatar_url);
  const fileRef = useRef<HTMLInputElement>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) { setAvatarFile(file); const reader = new FileReader(); reader.onload = (ev) => setAvatarPreview(ev.target?.result as string); reader.readAsDataURL(file); }
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    if (avatarFile) { const { error } = await uploadAvatar(user.id, avatarFile); if (error) toast.error("Failed to upload avatar: " + error); }
    const { error } = await updateProfile(user.id, { display_name: displayName, bio, website, username: uname.toLowerCase(), is_private: isPrivate });
    setSaving(false);
    if (error) { toast.error(error); } else { toast.success("Profile updated!"); onClose(); }
  };

  const inputClass = "w-full glass-panel rounded-2xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/50 transition-all";

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md p-0 gap-0 overflow-hidden rounded-2xl floating-card-static">
        <DialogTitle className="sr-only">Edit profile</DialogTitle>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/10">
          <button onClick={onClose}><X className="w-5 h-5" /></button>
          <span className="font-semibold text-sm">Edit profile</span>
          <button onClick={handleSave} disabled={saving} className="text-primary font-semibold text-sm hover:opacity-80 transition-opacity">
            {saving ? "Saving..." : "Done"}
          </button>
        </div>
        <div className="p-6 flex flex-col gap-5 max-h-[70vh] overflow-y-auto">
          <div className="flex flex-col items-center gap-2">
            <div className="p-[2px] rounded-full bg-gradient-to-tr from-primary to-amber-300 glow-amber-sm">
              <img src={avatarPreview || `https://ui-avatars.com/api/?name=${uname}&background=random&size=80`} alt="" className="w-20 h-20 rounded-full object-cover border-2 border-background" />
            </div>
            <button onClick={() => fileRef.current?.click()} className="text-primary text-sm font-semibold hover:opacity-80 transition-opacity">Change photo</button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
          </div>
          <div><label className="text-xs font-semibold block mb-1 text-muted-foreground uppercase tracking-wider">Username</label><input value={uname} onChange={(e) => setUname(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ""))} className={inputClass} /></div>
          <div><label className="text-xs font-semibold block mb-1 text-muted-foreground uppercase tracking-wider">Name</label><input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} /></div>
          <div><label className="text-xs font-semibold block mb-1 text-muted-foreground uppercase tracking-wider">Bio</label><textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={150} rows={3} className={`${inputClass} resize-none`} /><span className="text-[10px] text-muted-foreground">{bio.length}/150</span></div>
          <div><label className="text-xs font-semibold block mb-1 text-muted-foreground uppercase tracking-wider">Website</label><input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="yourwebsite.com" className={inputClass} /></div>
          <div className="flex items-center justify-between glass-panel rounded-2xl px-4 py-3">
            <div className="flex items-center gap-3">
              {isPrivate ? <Lock className="w-5 h-5 text-primary" /> : <Globe className="w-5 h-5 text-primary" />}
              <div>
                <p className="text-sm font-semibold">Private Account</p>
                <p className="text-[10px] text-muted-foreground">{isPrivate ? "Only approved vibers can see your posts" : "Anyone can see your posts"}</p>
              </div>
            </div>
            <button onClick={() => setIsPrivate(!isPrivate)} className={`w-11 h-6 rounded-full transition-all duration-250 relative ${isPrivate ? "bg-primary" : "bg-muted"}`}>
              <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all duration-250 ${isPrivate ? "left-[22px]" : "left-0.5"}`} />
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default Profile;
