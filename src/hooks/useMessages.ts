import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import type { Profile } from "@/hooks/useProfile";
import { liveRequest } from '@/lib/live';

export interface Conversation {
  id: string;
  user1_id: string;
  user2_id: string;
  created_at: string;
  updated_at: string;
  otherUser?: Profile;
  lastMessage?: Message;
  unreadCount: number;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  read_at: string | null;
  delivered_at?: string | null;
  shared_post_id?: string;
  type: string;
  audio_url: string | null;
  image_url: string | null;
}

export const useConversations = () => {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchConversations = useCallback(async () => {
    if (!user) return;
    const { data } = await api
      .from("conversations")
      .select("*")
      .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
      .order("updated_at", { ascending: false });

    if (!data) { setLoading(false); return; }

    // Fetch other user profiles and last messages
    const enriched = await Promise.all(
      data.map(async (conv) => {
        const otherUserId = conv.user1_id === user.id ? conv.user2_id : conv.user1_id;
        const [profileRes, msgRes, unreadRes] = await Promise.all([
          api.from("profiles").select("*").eq("user_id", otherUserId).maybeSingle(),
          api.from("messages").select("*").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(1),
          api.from("messages").select("id", { count: "exact", head: true })
            .eq("conversation_id", conv.id)
            .neq("sender_id", user.id)
            .is("read_at", null),
        ]);
        return {
          ...conv,
          otherUser: profileRes.data as Profile | undefined,
          lastMessage: msgRes.data?.[0] as Message | undefined,
          unreadCount: unreadRes.count || 0,
        } as Conversation;
      })
    );

    setConversations(enriched);
    setLoading(false);
  }, [user]);

  useEffect(() => { fetchConversations(); }, [fetchConversations]);

  // Realtime subscription for conversation updates
  useEffect(() => {
    if (!user) return;
    const channel = api
      .channel("conversations-realtime")
      .on("change", { event: "*", schema: "public", table: "conversations" }, () => {
        fetchConversations();
      })
      .on("change", { event: "INSERT", schema: "public", table: "messages" }, () => {
        fetchConversations();
      })
      .subscribe();

    return () => { api.removeChannel(channel); };
  }, [user, fetchConversations]);

  return { conversations, loading, refetch: fetchConversations };
};

export const useChat = (conversationId?: string) => {
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchMessages = useCallback(async () => {
    if (!conversationId) { setLoading(false); return; }
    const { data } = await api
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    setMessages((data as Message[]) || []);
    setLoading(false);
  }, [conversationId]);

  useEffect(() => { fetchMessages(); }, [fetchMessages]);

  // Authenticated SSE invalidations also resynchronize after reconnects.
  useEffect(() => {
    if (!conversationId) return;
    const channel = api.channel('chat-' + conversationId)
      .on('change', { event: '*', table: 'messages', filter: 'conversation_id=eq.' + conversationId }, () => { void fetchMessages(); })
      .subscribe();
    return () => api.removeChannel(channel);
  }, [conversationId, fetchMessages]);

  // Mark incoming messages as read
  const markAsRead = useCallback(async () => {
    if (!user || !conversationId) return;
    await api
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("conversation_id", conversationId)
      .neq("sender_id", user.id)
      .is("read_at", null);
  }, [user, conversationId]);

  // Auto-mark as read when messages load or new ones arrive
  useEffect(() => {
    if (messages.length > 0 && !document.hidden) markAsRead();
  }, [messages.length, markAsRead]);
  useEffect(() => { const read = () => { if (!document.hidden) void markAsRead(); }; document.addEventListener('visibilitychange', read); return () => document.removeEventListener('visibilitychange', read); }, [markAsRead]);

  const sendMessage = async (content: string, type: string = "text", audioUrl?: string, imageUrl?: string) => {
    if (!user || !conversationId) return;
    if (type === "text" && !content.trim()) return;
    const message = {
      conversation_id: conversationId,
      request_id: crypto.randomUUID(),
      content: content.trim() || (type === "voice" ? "🎤 Voice message" : "📷 Photo"),
      type,
      audio_url: audioUrl || null,
      image_url: imageUrl || null,
    };
    try { await liveRequest('message:send', message); }
    catch { const result = await api.from('messages').insert({ ...message, sender_id: user.id }); if (result.error) throw new Error(result.error.message); }
    await fetchMessages();
  };

  return { messages, loading, sendMessage, markAsRead };
};

export const getOrCreateConversation = async (currentUserId: string, otherUserId: string): Promise<string | null> => {
  // Check if conversation exists (either direction)
  const { data: existing } = await api
    .from("conversations")
    .select("id")
    .or(`and(user1_id.eq.${currentUserId},user2_id.eq.${otherUserId}),and(user1_id.eq.${otherUserId},user2_id.eq.${currentUserId})`)
    .maybeSingle();

  if (existing) return existing.id;

  // Create new conversation (user1 = smaller id to avoid duplicates)
  const [u1, u2] = currentUserId < otherUserId ? [currentUserId, otherUserId] : [otherUserId, currentUserId];
  const { data, error } = await api
    .from("conversations")
    .insert({ user1_id: u1, user2_id: u2 })
    .select("id")
    .single();

  if (error) return null;
  return data.id;
};

export const useFollowedUsers = () => {
  const { user } = useAuth();
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      // Get users the current user follows
      const { data: follows } = await api
        .from("follows")
        .select("following_id")
        .eq("follower_id", user.id);

      if (!follows?.length) { setLoading(false); return; }

      // Check mutual follows
      const followingIds = follows.map((f) => f.following_id);
      const { data: mutuals } = await api
        .from("follows")
        .select("follower_id")
        .eq("following_id", user.id)
        .in("follower_id", followingIds);

      if (!mutuals?.length) { setLoading(false); return; }

      const mutualIds = mutuals.map((m) => m.follower_id);
      const { data: profiles } = await api
        .from("profiles")
        .select("*")
        .in("user_id", mutualIds);

      setUsers((profiles as Profile[]) || []);
      setLoading(false);
    })();
  }, [user]);

  return { users, loading };
};

export const useTypingIndicator = (conversationId?: string) => {
  const { user } = useAuth();
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const channelRef = useRef<ReturnType<typeof api.channel>>();

  useEffect(() => {
    if (!conversationId || !user) return;

    const channel = api.channel(`typing-${conversationId}`);
    channelRef.current = channel;

    channel
      .on("broadcast", { event: "typing" }, (payload) => {
        if (payload.payload?.user_id !== user.id) {
          setIsOtherTyping(payload.payload?.typing !== false);
          clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(() => setIsOtherTyping(false), 2500);
        }
      })
      .subscribe();

    return () => {
      clearTimeout(timeoutRef.current);
      api.removeChannel(channel);
    };
  }, [conversationId, user]);

  const sendTyping = useCallback(() => {
    if (!channelRef.current || !user) return;
    channelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { user_id: user.id },
    });
  }, [user]);

  return { isOtherTyping, sendTyping };
};
