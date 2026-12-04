import { useState, useRef, useEffect } from "react";
import AppLayout from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/hooks/useProfile";
import { useConversations, useChat, useFollowedUsers, getOrCreateConversation, useTypingIndicator } from "@/hooks/useMessages";
import type { Conversation } from "@/hooks/useMessages";
import { Edit, Send, ArrowLeft, Search, Check, CheckCheck, Mic, Square, X, Play, Pause, Image, Smile, Trash2 } from "lucide-react";
import { useLastSeen } from "@/hooks/usePresence";
import { toast } from "sonner";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDistanceToNow } from "date-fns";
import { useOnlineUsers } from "@/hooks/usePresence";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { api } from "@/lib/api";
import { Link } from 'react-router-dom';

const Messages = () => {
  const { user } = useAuth();
  const { profile } = useProfile(user?.id);
  const { conversations, loading: convsLoading } = useConversations();
  const { isOnline } = useOnlineUsers();
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [showNewMsg, setShowNewMsg] = useState(false);
  const [mobileShowChat, setMobileShowChat] = useState(false);

  const handleSelectConv = (conv: Conversation) => {
    setSelectedConv(conv);
    setMobileShowChat(true);
  };

  const handleNewConversation = async (otherUserId: string) => {
    if (!user) return;
    const convId = await getOrCreateConversation(user.id, otherUserId);
    if (convId) {
      setShowNewMsg(false);
      // Find or create the conversation in our list
      const existing = conversations.find((c) => c.id === convId);
      if (existing) {
        handleSelectConv(existing);
      } else {
        // Will be picked up by realtime, select after small delay
        setTimeout(() => {
          setSelectedConv((prev) => prev);
          window.location.reload(); // Force refresh to pick up new conversation
        }, 500);
      }
    }
  };

  return (
    <AppLayout>
      <div className="flex h-[calc(100vh-120px)] md:h-[calc(100vh-64px)] max-w-[1000px] mx-auto floating-card-static overflow-hidden">
        {/* Conversation List */}
        <div className={`w-full md:w-[350px] border-r border-border/10 flex flex-col ${mobileShowChat ? "hidden md:flex" : "flex"}`}>
          <div className="flex items-center justify-between px-5 py-4">
            <h1 className="text-xl font-bold">{profile?.username || "Messages"}</h1>
            <button onClick={() => setShowNewMsg(true)} className="icon-glow transition-all duration-300">
              <Edit className="w-6 h-6" />
            </button>
          </div>
          <ScrollArea className="flex-1">
            {convsLoading ? (
              <div className="flex items-center justify-center py-10">
                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            ) : conversations.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-10">
                <p className="text-sm text-muted-foreground">No conversations yet</p>
              </div>
            ) : (
              conversations.map((conv) => (
                <ConversationItem
                  key={conv.id}
                  conversation={conv}
                  isActive={selectedConv?.id === conv.id}
                  currentUserId={user?.id || ""}
                  isOnline={isOnline(conv.otherUser?.user_id || "")}
                  onClick={() => handleSelectConv(conv)}
                />
              ))
            )}
          </ScrollArea>
        </div>

        {/* Chat View */}
        <div className={`flex-1 flex-col ${mobileShowChat ? "flex" : "hidden md:flex"}`}>
          {selectedConv ? (
            <ChatView
              conversation={selectedConv}
              currentUserId={user?.id || ""}
              isOnline={isOnline(selectedConv.otherUser?.user_id || "")}
              onBack={() => setMobileShowChat(false)}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center glass-panel rounded-2xl p-10">
                <div className="w-24 h-24 rounded-full border border-border flex items-center justify-center mx-auto mb-3 glow-amber">
                  <Edit className="w-10 h-10 text-primary" />
                </div>
                <h2 className="text-xl font-light mb-1">Your messages</h2>
                <p className="text-sm text-muted-foreground mb-4">Send a message to start a chat.</p>
                <button
                  onClick={() => setShowNewMsg(true)}
                  className="btn-primary-glass text-primary-foreground px-6 py-2.5 rounded-xl text-sm font-semibold"
                >
                  Send message
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <NewMessageDialog
        open={showNewMsg}
        onClose={() => setShowNewMsg(false)}
        onSelect={handleNewConversation}
      />
    </AppLayout>
  );
};

const ConversationItem = ({
  conversation,
  isActive,
  currentUserId,
  isOnline,
  onClick,
}: {
  conversation: Conversation;
  isActive: boolean;
  currentUserId: string;
  isOnline: boolean;
  onClick: () => void;
}) => {
  const other = conversation.otherUser;
  const avatarUrl = other?.avatar_url || `https://ui-avatars.com/api/?name=${other?.username || "U"}&background=random&size=48`;
  const lastMsg = conversation.lastMessage;

  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-5 py-3 text-left transition-all duration-200 glass-hover ${
        isActive ? "glass-panel-heavy" : ""
      }`}
    >
      <div className="relative">
        <Avatar className="w-12 h-12 shrink-0">
          <AvatarImage src={avatarUrl} />
          <AvatarFallback>{other?.username?.[0]?.toUpperCase() || "U"}</AvatarFallback>
        </Avatar>
        {isOnline && (
          <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-background" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm truncate">{other?.display_name || other?.username || "User"}</p>
        {lastMsg && (
          <p className="text-xs text-muted-foreground truncate">
            {lastMsg.sender_id === currentUserId ? "You: " : ""}
            {lastMsg.type === "voice" ? "🎤 Voice message" : lastMsg.type === "image" ? "📷 Photo" : lastMsg.content}
            {" · "}
            {formatDistanceToNow(new Date(lastMsg.created_at), { addSuffix: false })}
          </p>
        )}
      </div>
      {conversation.unreadCount > 0 && (
        <span className="shrink-0 min-w-[20px] h-5 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold px-1.5">
          {conversation.unreadCount}
        </span>
      )}
    </button>
  );
};

const ChatView = ({
  conversation,
  currentUserId,
  isOnline,
  onBack,
}: {
  conversation: Conversation;
  currentUserId: string;
  isOnline: boolean;
  onBack: () => void;
}) => {
  const { messages, loading, sendMessage } = useChat(conversation.id);
  const { isOtherTyping, sendTyping } = useTypingIndicator(conversation.id);
  const { isRecording, duration, formatDuration, startRecording, stopRecording, cancelRecording } = useVoiceRecorder();
  const [input, setInput] = useState("");
  const [sendingVoice, setSendingVoice] = useState(false);
  const [sendingImage, setSendingImage] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [imagePreview, setImagePreview] = useState<{ file: File; url: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const other = conversation.otherUser;
  const avatarUrl = other?.avatar_url || `https://ui-avatars.com/api/?name=${other?.username || "U"}&background=random&size=48`;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isOtherTyping]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInput(e.target.value);
    if (e.target.value.trim()) sendTyping();
  };

  const handleSend = async () => {
    if (!input.trim()) return;
    const msg = input;
    setInput("");
    await sendMessage(msg);
  };

  const handleSendVoice = async () => {
    setSendingVoice(true);
    const blob = await stopRecording();
    if (!blob) { setSendingVoice(false); return; }
    const fileName = `voice_${Date.now()}_${Math.random().toString(36).slice(2)}.webm`;
    const { data, error } = await api.storage.from("voice-notes").upload(fileName, blob, {
      contentType: "audio/webm",
    });
    if (error || !data) { setSendingVoice(false); return; }
    const { data: urlData } = api.storage.from("voice-notes").getPublicUrl(data.path);
    await sendMessage("🎤 Voice message", "voice", urlData.publicUrl);
    setSendingVoice(false);
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setImagePreview({ file, url });
    e.target.value = "";
  };

  const handleSendImage = async () => {
    if (!imagePreview) return;
    setSendingImage(true);
    const ext = imagePreview.file.name.split(".").pop() || "jpg";
    const fileName = `img_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
    const { data, error } = await api.storage.from("chat-media").upload(fileName, imagePreview.file, {
      contentType: imagePreview.file.type,
    });
    URL.revokeObjectURL(imagePreview.url);
    setImagePreview(null);
    if (error || !data) { setSendingImage(false); return; }
    const { data: urlData } = api.storage.from("chat-media").getPublicUrl(data.path);
    await sendMessage(input.trim() || "📷 Photo", "image", undefined, urlData.publicUrl);
    setInput("");
    setSendingImage(false);
  };

  const cancelImagePreview = () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview.url);
    setImagePreview(null);
  };

  const insertEmoji = (emoji: string) => {
    setInput((prev) => prev + emoji);
    setShowEmoji(false);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
        <button onClick={onBack} className="md:hidden icon-glow">
          <ArrowLeft className="w-6 h-6" />
        </button>
        <div className="relative">
          <Avatar className="w-8 h-8">
            <AvatarImage src={avatarUrl} />
            <AvatarFallback>{other?.username?.[0]?.toUpperCase() || "U"}</AvatarFallback>
          </Avatar>
          {isOnline && (
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-green-500 border-2 border-background" />
          )}
        </div>
        <ChatHeaderStatus other={other} isOnline={isOnline} />
      </div>

      {/* Messages */}
      <ScrollArea className="flex-1 px-4 py-3">
        {loading ? (
          <div className="flex justify-center py-10">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 gap-2">
            <Avatar className="w-16 h-16">
              <AvatarImage src={avatarUrl} />
              <AvatarFallback>{other?.username?.[0]?.toUpperCase() || "U"}</AvatarFallback>
            </Avatar>
            <p className="font-semibold">{other?.display_name || other?.username}</p>
            <p className="text-xs text-muted-foreground">Start the conversation!</p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {messages.map((msg, idx) => {
              const isMine = msg.sender_id === currentUserId;
              const isLastInGroup = idx === messages.length - 1 || messages[idx + 1]?.sender_id !== msg.sender_id;
              return (
              <div key={msg.id} className={`flex flex-col ${isMine ? "items-end" : "items-start"} group/msg`}>
                  {isMine && (
                    <button
                      onClick={async () => {
                        const { error } = await api.from("messages").delete().eq("id", msg.id).eq("sender_id", currentUserId);
                        if (error) { toast.error("Failed to unsend"); } else { toast.success("Message unsent"); }
                      }}
                      className="opacity-0 group-hover/msg:opacity-100 text-[10px] text-muted-foreground hover:text-destructive transition-all mb-0.5 flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Unsend
                    </button>
                  )}
                  {msg.type === "image" && msg.image_url ? (
                    <div className={`max-w-[70%] rounded-2xl overflow-hidden ${isMine ? "rounded-br-md" : "rounded-bl-md"}`}>
                      <img
                        src={msg.image_url}
                        alt="Shared image"
                        className="max-w-full max-h-[300px] object-cover rounded-2xl cursor-pointer"
                        onClick={() => window.open(msg.image_url!, "_blank")}
                      />
                      {msg.content && msg.content !== "📷 Photo" && (
                        <div className={`px-3.5 py-1.5 text-sm ${isMine ? "btn-primary-glass text-primary-foreground" : "glass-panel"}`}>
                          {msg.content}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      className={`max-w-[70%] px-3.5 py-2 rounded-2xl text-sm ${
                        isMine
                          ? "btn-primary-glass text-primary-foreground rounded-br-md"
                          : "glass-panel rounded-bl-md"
                      }`}
                    >
                      {msg.type === "voice" && msg.audio_url ? (
                        <VoiceMessagePlayer src={msg.audio_url} isMine={isMine} />
                      ) : (
                        msg.shared_post_id ? <Link to={`/post/${msg.shared_post_id}`} className="underline">{msg.content}</Link> : msg.content
                      )}
                    </div>
                  )}
                  {isMine && isLastInGroup && (
                    <div className="flex items-center gap-0.5 mt-0.5 mr-1">
                      {msg.read_at ? (
                        <CheckCheck className="w-3.5 h-3.5 text-primary" />
                      ) : msg.delivered_at ? (
                        <CheckCheck aria-label="Delivered" className="w-3.5 h-3.5 text-muted-foreground" />
                      ) : (
                        <Check aria-label="Sent" className="w-3.5 h-3.5 text-muted-foreground" />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
        {isOtherTyping && (
          <div role="status" aria-label="Typing" className="flex justify-start px-1 pb-1">
            <div className="glass-panel rounded-2xl rounded-bl-md px-4 py-2.5 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:0ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:300ms]" />
            </div>
          </div>
        )}
      </ScrollArea>

      {/* Image Preview */}
      {imagePreview && (
        <div className="px-4 py-2 border-t border-border">
          <div className="relative inline-block">
            <img src={imagePreview.url} alt="Preview" className="max-h-[150px] rounded-xl object-cover" />
            <button
              onClick={cancelImagePreview}
              className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={handleImageSelect}
      />
      <div className="px-4 py-3 border-t border-border">
        {isRecording ? (
          <div className="flex items-center gap-3 glass-panel rounded-full px-4 py-2">
            <button onClick={cancelRecording} className="text-destructive icon-glow">
              <X className="w-5 h-5" />
            </button>
            <div className="flex-1 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-destructive animate-pulse" />
              <span className="text-sm font-medium">{formatDuration(duration)}</span>
              <span className="text-xs text-muted-foreground">Recording...</span>
            </div>
            <button
              onClick={handleSendVoice}
              disabled={sendingVoice}
              className="text-primary icon-glow transition-all"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 glass-panel rounded-full px-3 py-1">
            <EmojiPicker onSelect={insertEmoji} />
            <Input
              value={input}
              onChange={handleInputChange}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (imagePreview) void handleSendImage(); else void handleSend();
                }
              }}
              placeholder="Message..."
              className="border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 text-sm"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="text-primary icon-glow transition-all shrink-0"
            >
              <Image className="w-5 h-5" />
            </button>
            {input.trim() || imagePreview ? (
              <button
                onClick={imagePreview ? handleSendImage : handleSend}
                disabled={sendingImage}
                className="text-primary icon-glow transition-all shrink-0"
              >
                <Send className="w-5 h-5" />
              </button>
            ) : (
              <button
                onClick={startRecording}
                className="text-primary icon-glow transition-all shrink-0"
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const ChatHeaderStatus = ({ other, isOnline }: { other: import('@/hooks/useProfile').Profile; isOnline: boolean }) => {
  const lastSeen = useLastSeen(other?.user_id);
  const formatLastSeen = (dateStr: string | null) => {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    const now = new Date();
    const diffMins = Math.floor((now.getTime() - d.getTime()) / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return d.toLocaleDateString();
  };
  return (
    <div className="flex flex-col">
      <span className="font-semibold text-sm">{other?.display_name || other?.username || "User"}</span>
      {isOnline ? (
        <span className="text-[11px] text-green-500">Active now</span>
      ) : lastSeen ? (
        <span className="text-[11px] text-muted-foreground">Last seen {formatLastSeen(lastSeen)}</span>
      ) : null}
    </div>
  );
};

const VoiceMessagePlayer = ({ src, isMine }: { src: string; isMine: boolean }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [error, setError] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => setProgress(audio.currentTime);
    const onMeta = () => setAudioDuration(audio.duration);
    const onEnd = () => { setPlaying(false); setProgress(0); };
    const onError = () => { setError(true); setPlaying(false); };
    const onCanPlay = () => setError(false);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("ended", onEnd);
    audio.addEventListener("error", onError);
    audio.addEventListener("canplaythrough", onCanPlay);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("ended", onEnd);
      audio.removeEventListener("error", onError);
      audio.removeEventListener("canplaythrough", onCanPlay);
    };
  }, []);

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      try {
        // Reload source if there was an error
        if (error) {
          audio.load();
          setError(false);
        }
        await audio.play();
        setPlaying(true);
      } catch (e) {
        console.error("Audio playback failed:", e);
        // Try reloading the audio
        audio.load();
        try {
          await audio.play();
          setPlaying(true);
        } catch {
          setError(true);
        }
      }
    }
  };

  const fmt = (s: number) => {
    if (!isFinite(s)) return "0:00";
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  const pct = audioDuration > 0 ? (progress / audioDuration) * 100 : 0;

  return (
    <div className="flex items-center gap-2 min-w-[160px]">
      <audio ref={audioRef} src={src} preload="auto" crossOrigin="anonymous" />
      <button onClick={toggle} className="shrink-0">
        {error ? (
          <Play className="w-5 h-5 text-destructive" />
        ) : playing ? (
          <Pause className="w-5 h-5" />
        ) : (
          <Play className="w-5 h-5" />
        )}
      </button>
      <div className="flex-1 flex flex-col gap-1">
        <div className="h-1 rounded-full bg-background/30 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${isMine ? "bg-primary-foreground/70" : "bg-primary"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="text-[10px] opacity-70">
          {error ? "Error" : fmt(playing ? progress : audioDuration)}
        </span>
      </div>
    </div>
  );
};

const EMOJI_LIST = [
  "😀", "😂", "🥰", "😍", "😘", "😎", "🤩", "😊",
  "🥺", "😢", "😭", "😤", "🤔", "🤗", "🤭", "😏",
  "👍", "👎", "👏", "🙌", "💪", "🤝", "✌️", "🤞",
  "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍",
  "🔥", "⭐", "✨", "💫", "🎉", "🎊", "💯", "👀",
  "😈", "💀", "👻", "🤡", "💩", "🙈", "🙉", "🙊",
  "🍕", "🍔", "☕", "🍺", "🎵", "🎶", "📸", "💬",
];

const EmojiPicker = ({ onSelect }: { onSelect: (emoji: string) => void }) => {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="text-muted-foreground hover:text-primary icon-glow transition-all shrink-0">
          <Smile className="w-5 h-5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-2 glass-panel-heavy" side="top" align="start">
        <div className="grid grid-cols-8 gap-1">
          {EMOJI_LIST.map((emoji) => (
            <button
              key={emoji}
              onClick={() => onSelect(emoji)}
              className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-accent transition-colors text-lg"
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};

const NewMessageDialog = ({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (userId: string) => void;
}) => {
  const { users, loading } = useFollowedUsers();
  const [search, setSearch] = useState("");

  const filtered = users.filter(
    (u) =>
      u.username.toLowerCase().includes(search.toLowerCase()) ||
      u.display_name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="glass-panel-heavy sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <span className="text-sm font-semibold">To:</span>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search..."
            className="border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 text-sm"
          />
        </div>
        <ScrollArea className="max-h-[300px]">
          {loading ? (
            <div className="flex justify-center py-6">
              <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              {users.length === 0 ? "No mutual vibers yet" : "No results found"}
            </p>
          ) : (
            filtered.map((u) => {
              const avatarUrl = u.avatar_url || `https://ui-avatars.com/api/?name=${u.username}&background=random&size=48`;
              return (
                <button
                  key={u.user_id}
                  onClick={() => onSelect(u.user_id)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl glass-hover text-left"
                >
                  <Avatar className="w-10 h-10">
                    <AvatarImage src={avatarUrl} />
                    <AvatarFallback>{u.username[0]?.toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div>
                    <p className="font-semibold text-sm">{u.display_name || u.username}</p>
                    <p className="text-xs text-muted-foreground">@{u.username}</p>
                  </div>
                </button>
              );
            })
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};

export default Messages;
