import type { Rows } from '@/lib/records';
import { useState, useRef, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { Heart, MessageCircle, Send, Bookmark, MoreHorizontal, BadgeCheck, Trash2, Forward } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { api, request } from "@/lib/api";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { getOrCreateConversation } from "@/hooks/useMessages";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface Comment {
  id: string;
  text: string;
  created_at: string;
  username: string;
  avatar_url: string | null;
}

interface PostCardProps {
  post: {
    id: string;
    username: string;
    userAvatar: string;
    isVerified?: boolean;
    imageUrl: string;
    caption: string;
    location?: string;
    likesCount: number;
    commentsCount: number;
    isLiked: boolean;
    isSaved: boolean;
    timestamp: string;
    userId: string;
  };
  onDelete?: (postId: string) => void;
}

const PostCard = ({ post, onDelete }: PostCardProps) => {
  const { user } = useAuth();
  const [liked, setLiked] = useState(post.isLiked);
  const [likesCount, setLikesCount] = useState(post.likesCount);
  const [saved, setSaved] = useState(post.isSaved);
  const [showDoubleTapHeart, setShowDoubleTapHeart] = useState(false);
  const [showFullCaption, setShowFullCaption] = useState(false);
  const [comment, setComment] = useState("");
  const [comments, setComments] = useState<Comment[]>([]);
  const [showComments, setShowComments] = useState(false);
  const [commentsCount, setCommentsCount] = useState(post.commentsCount);
  const [deleted, setDeleted] = useState(false);
  const [showShareDialog, setShowShareDialog] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const lastTap = useRef(0);
  const article = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!article.current || user?.id === post.userId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(entries => { clearTimeout(timer); if (entries[0].intersectionRatio >= .5 && !document.hidden) timer = setTimeout(() => { if (!document.hidden) void request('/api/v2/track', { method: 'POST', body: JSON.stringify({ type: 'impression', resource_id: post.id }) }).catch(() => {}); }, 1000); }, { threshold: .5 });
    observer.observe(article.current); return () => { clearTimeout(timer); observer.disconnect(); };
  }, [post.id, post.userId, user?.id]);

  const isOwnPost = user?.id === post.userId;
  useEffect(() => { if (user) api.from('saved_posts').select('id').eq('user_id', user.id).eq('post_id', post.id).maybeSingle().then(({ data }) => setSaved(!!data)); }, [user, post.id]);
  const toggleSaved = async () => {
    if (!user) return;
    const result = saved ? await api.from('saved_posts').delete().eq('user_id', user.id).eq('post_id', post.id) : await api.from('saved_posts').insert({ user_id: user.id, post_id: post.id });
    if (!result.error) setSaved(!saved);
  };

  const fetchComments = useCallback(async () => {
    const { data } = await api.from("comments").select("*").eq("post_id", post.id).order("created_at", { ascending: true });
    if (!data?.length) { setComments([]); return; }
    const userIds = [...new Set(data.map((c) => c.user_id))];
    const { data: profiles } = await api.from("profiles").select("user_id, username, avatar_url").in("user_id", userIds);
    const pMap: Record<string, Rows['profiles']> = {};
    profiles?.forEach((p) => { pMap[p.user_id] = p; });
    setComments(data.map((c) => ({
      id: c.id, text: c.text, created_at: c.created_at,
      username: pMap[c.user_id]?.username || "unknown",
      avatar_url: pMap[c.user_id]?.avatar_url,
    })));
  }, [post.id]);

  useEffect(() => { if (showComments) void fetchComments(); }, [showComments, fetchComments]);
  useEffect(() => {
    if (!user) return;
    const refresh = async () => {
      const [likes, count, mine, bookmark] = await Promise.all([
        api.from('likes').select('id', { count: 'exact', head: true }).eq('post_id', post.id),
        api.from('comments').select('id', { count: 'exact', head: true }).eq('post_id', post.id),
        api.from('likes').select('id').eq('post_id', post.id).eq('user_id', user.id).maybeSingle(),
        api.from('saved_posts').select('id').eq('post_id', post.id).eq('user_id', user.id).maybeSingle(),
      ]);
      if (!likes.error) setLikesCount(likes.count || 0); if (!count.error) setCommentsCount(count.count || 0);
      if (!mine.error) setLiked(!!mine.data); if (!bookmark.error) setSaved(!!bookmark.data);
      if (showComments) await fetchComments();
    };
    const channel = api.channel(`post-${post.id}`).on('change', { event: '*', table: 'likes', filter: `post_id=eq.${post.id}` }, () => void refresh()).on('change', { event: '*', table: 'comments', filter: `post_id=eq.${post.id}` }, () => void refresh()).on('change', { event: '*', table: 'saved_posts', filter: `post_id=eq.${post.id}` }, () => void refresh()).subscribe();
    return () => api.removeChannel(channel);
  }, [post.id, user, showComments, fetchComments]);

  const handleLike = async () => {
    if (!user) return;
    const newLiked = !liked;
    setLiked(newLiked);
    setLikesCount((c) => newLiked ? c + 1 : c - 1);
    if (newLiked) {
      await api.from("likes").insert({ user_id: user.id, post_id: post.id });
    } else {
      await api.from("likes").delete().eq("user_id", user.id).eq("post_id", post.id);
    }
  };

  const handleDoubleTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      if (!liked) handleLike();
      setShowDoubleTapHeart(true);
      setTimeout(() => setShowDoubleTapHeart(false), 800);
    }
    lastTap.current = now;
  };

  const handleComment = async () => {
    if (!user || !comment.trim()) return;
    const result = await api.from("comments").insert({ user_id: user.id, post_id: post.id, text: comment.trim() });
    if (result.error) return;
    setComment("");
    setCommentsCount((c) => c + 1);
    void fetchComments();
  };

  const handleDeletePost = async () => {
    if (!isOwnPost) return;
    const { error } = await api.from("posts").delete().eq("id", post.id).eq("user_id", user!.id);
    if (error) { toast.error("Failed to delete post"); }
    else { toast.success("Post deleted"); setDeleted(true); onDelete?.(post.id); }
  };

  if (deleted) return null;

  const formatCount = (n: number) => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}m`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return n.toLocaleString();
  };

  const captionThreshold = 80;
  const isLongCaption = post.caption.length > captionThreshold;

  return (
    <article
      ref={article}
      className="floating-card overflow-hidden micro-slide-in group/card"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Image with overlay elements */}
      <div className="relative w-full select-none" onClick={handleDoubleTap}>
        <img src={post.imageUrl} alt="Post" className="w-full object-cover transition-transform duration-500 group-hover/card:scale-[1.02]" loading="lazy" style={{ minHeight: '200px' }} />

        {/* Double tap heart */}
        {showDoubleTapHeart && (
          <Heart className="absolute top-1/2 left-1/2 w-20 h-20 text-primary ig-double-tap-heart pointer-events-none drop-shadow-lg" fill="hsl(36, 100%, 55%)" style={{ transformOrigin: "top left" }} />
        )}

        {/* Floating profile info (top-left overlay) */}
        <div className="absolute top-3 left-3 flex items-center gap-2">
          <Link to={`/profile/${post.username}`} className="active:scale-95 transition-transform duration-150">
            <img src={post.userAvatar} alt={post.username} className="w-8 h-8 rounded-full object-cover ring-2 ring-white/20 shadow-lg" />
          </Link>
          <div className="bg-black/40 backdrop-blur-md rounded-full px-2.5 py-1">
            <Link to={`/profile/${post.username}`} className="text-xs font-semibold text-white hover:text-primary transition-colors">
              {post.username}
            </Link>
            {post.isVerified && <BadgeCheck className="w-3 h-3 text-primary fill-primary stroke-white inline ml-1" />}
          </div>
        </div>

        {/* More options (top-right) */}
        <div className="absolute top-3 right-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="w-8 h-8 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white hover:text-primary transition-all duration-250 active:scale-90">
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="floating-card-static">
              {isOwnPost && (
                <DropdownMenuItem onClick={handleDeletePost} className="text-destructive focus:text-destructive">
                  <Trash2 className="w-4 h-4 mr-2" /> Delete Post
                </DropdownMenuItem>
              )}
              <DropdownMenuItem>
                <Link to={`/profile/${post.username}`} className="flex items-center w-full">View Profile</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Right side action bar */}
        <div
          className={`absolute right-3 top-1/2 -translate-y-1/2 flex flex-col gap-3 transition-all duration-250 ${
            isHovered ? 'opacity-100 translate-x-0' : 'opacity-40 translate-x-1'
          }`}
        >
          <button onClick={handleLike} className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center transition-all duration-200 hover:scale-110 hover:bg-black/60 active:scale-90">
            <Heart className={`w-5 h-5 transition-all ${liked ? "ig-heart-pop text-red-500" : "text-white"}`} fill={liked ? "currentColor" : "none"} />
          </button>
          <button onClick={() => setShowComments((p) => !p)} className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white transition-all duration-200 hover:scale-110 hover:bg-black/60 active:scale-90">
            <MessageCircle className="w-5 h-5" />
          </button>
          <button onClick={() => setShowShareDialog(true)} className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white transition-all duration-200 hover:scale-110 hover:bg-black/60 active:scale-90">
            <Send className="w-5 h-5" />
          </button>
          <button onClick={toggleSaved} className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center transition-all duration-200 hover:scale-110 hover:bg-black/60 active:scale-90">
            <Bookmark className={`w-5 h-5 transition-all ${saved ? "text-primary" : "text-white"}`} fill={saved ? "currentColor" : "none"} />
          </button>
        </div>

        {/* Bottom gradient with caption */}
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent p-4 pt-12">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs font-semibold text-white/90">{formatCount(likesCount)} Vibes</p>
            <p className="text-[10px] text-white/50 uppercase tracking-wide">{post.timestamp}</p>
          </div>
          {post.caption && (
            <p className="text-xs text-white/80 leading-relaxed">
              <span className="font-semibold text-white mr-1">{post.username}</span>
              {isLongCaption && !showFullCaption
                ? <>{post.caption.slice(0, captionThreshold)}...<button onClick={(e) => { e.stopPropagation(); setShowFullCaption(true); }} className="text-white/50 ml-1 hover:text-white transition-colors">more</button></>
                : post.caption}
            </p>
          )}
          {post.location && <p className="text-[10px] text-white/40 mt-0.5">{post.location}</p>}
        </div>
      </div>

      {/* Comments section (expandable) */}
      {showComments && (
        <div className="px-4 py-3 border-t border-border/10">
          <div className="space-y-2 max-h-[180px] overflow-y-auto mb-2">
            {comments.length === 0 ? (
              <p className="text-xs text-muted-foreground">No comments yet.</p>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="flex items-start gap-2 animate-fade-in">
                  <Link to={`/profile/${c.username}`}>
                    <img src={c.avatar_url || `https://ui-avatars.com/api/?name=${c.username}&background=random&size=32`} alt={c.username} className="w-5 h-5 rounded-full object-cover shrink-0 mt-0.5" />
                  </Link>
                  <div className="min-w-0">
                    <p className="text-xs text-foreground">
                      <Link to={`/profile/${c.username}`} className="font-semibold mr-1 hover:text-primary transition-colors">{c.username}</Link>
                      {c.text}
                    </p>
                    <p className="text-[9px] text-muted-foreground">{formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}</p>
                  </div>
                </div>
              ))
            )}
          </div>
          {commentsCount > 0 && !showComments && (
            <button onClick={() => setShowComments(true)} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              View all {commentsCount} comments
            </button>
          )}
        </div>
      )}

      {/* Comment input */}
      <div className="flex items-center px-4 py-2.5 border-t border-border/10">
        <input
          placeholder="Add a comment..."
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleComment()}
          className="flex-1 text-xs bg-transparent outline-none text-foreground placeholder:text-muted-foreground"
        />
        {comment.trim() && (
          <button className="text-primary font-semibold text-xs ml-2 hover:opacity-80 transition-opacity active:scale-95" onClick={handleComment}>Post</button>
        )}
      </div>

      {/* Share Dialog */}
      <SharePostDialog
        open={showShareDialog}
        onClose={() => setShowShareDialog(false)}
        postId={post.id}
        postCaption={post.caption}
        postImageUrl={post.imageUrl}
      />
    </article>
  );
};

const SharePostDialog = ({
  open, onClose, postId, postCaption, postImageUrl,
}: {
  open: boolean; onClose: () => void; postId: string; postCaption: string; postImageUrl: string;
}) => {
  const { user } = useAuth();
  const [users, setUsers] = useState<Rows['profiles'][]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    (async () => {
      setLoading(true);
      const { data: following } = await api.from("follows").select("following_id").eq("follower_id", user.id);
      if (!following?.length) { setUsers([]); setLoading(false); return; }
      const followingIds = following.map((f) => f.following_id);
      const { data: mutuals } = await api.from("follows").select("follower_id").eq("following_id", user.id).in("follower_id", followingIds);
      if (!mutuals?.length) { setUsers([]); setLoading(false); return; }
      const mutualIds = mutuals.map((m) => m.follower_id);
      const { data: profiles } = await api.from("profiles").select("*").in("user_id", mutualIds);
      setUsers(profiles || []);
      setLoading(false);
    })();
  }, [open, user]);

  const filtered = users.filter(
    (u) => u.username.toLowerCase().includes(search.toLowerCase()) || u.display_name.toLowerCase().includes(search.toLowerCase())
  );

  const handleShare = async (targetUserId: string) => {
    if (!user) return;
    setSending(targetUserId);
    const convId = await getOrCreateConversation(user.id, targetUserId);
    if (convId) {
      const result = await api.from("messages").insert({ conversation_id: convId, sender_id: user.id, request_id: crypto.randomUUID(), shared_post_id: postId, content: `📸 Shared a post: ${postCaption || "Check this out!"}`, type: "text", image_url: postImageUrl });
      if (!result.error) { toast.success("Post shared!"); onClose(); }
    } else { toast.error("Could not share post"); }
    setSending(null);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="floating-card-static sm:max-w-md">
        <DialogHeader><DialogTitle>Share post</DialogTitle></DialogHeader>
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <span className="text-sm font-semibold">To:</span>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search..." className="border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 text-sm" />
        </div>
        <ScrollArea className="max-h-[300px]">
          {loading ? (
            <div className="flex justify-center py-6"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">{users.length === 0 ? "No mutual vibers to share with" : "No results found"}</p>
          ) : (
            filtered.map((u) => {
              const avatarUrl = u.avatar_url || `https://ui-avatars.com/api/?name=${u.username}&background=random&size=48`;
              return (
                <button key={u.user_id} onClick={() => handleShare(u.user_id)} disabled={sending === u.user_id} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl glass-hover text-left">
                  <Avatar className="w-10 h-10"><AvatarImage src={avatarUrl} /><AvatarFallback>{u.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                  <div className="flex-1"><p className="font-semibold text-sm">{u.display_name || u.username}</p><p className="text-xs text-muted-foreground">@{u.username}</p></div>
                  {sending === u.user_id ? <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" /> : <Forward className="w-5 h-5 text-primary" />}
                </button>
              );
            })
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};

export default PostCard;
