import { useRef, useEffect } from "react";
import AppLayout from "@/components/layout/AppLayout";
import { Send, Sparkles, Trash2, Bot, User, Square, RotateCcw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { motion, AnimatePresence } from "framer-motion";
import { useAiChat } from "@/hooks/useAiChat";
import { useReducedMotion } from "@/hooks/useReducedMotion";

const AiChat = () => {
  const { messages, input, setInput, isLoading, isClearing, historyLoading, historyFailed, configured,
    error, send: handleSend, clearHistory, stop, reloadHistory } = useAiChat();
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const followRef = useRef(true);
  const reducedMotion = useReducedMotion();
  useEffect(() => { if (followRef.current) bottomRef.current?.scrollIntoView({ behavior: "instant" }); }, [messages, isLoading]);
  useEffect(() => {
    if (inputRef.current) { inputRef.current.style.height = "24px"; inputRef.current.style.height = Math.min(inputRef.current.scrollHeight, 120) + "px"; }
  }, [input]);
  const send = () => { followRef.current = true; void handleSend(); };

  return (
    <AppLayout>
      <div className="max-w-[850px] mx-auto flex flex-col h-[calc(100dvh-184px)] md:h-[calc(100dvh-64px)]">
        {/* Header */}
        <div className="floating-card-static shrink-0 flex items-center justify-between px-5 py-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-primary to-amber-300 flex items-center justify-center glow-amber-sm">
              <Sparkles className="w-4 h-4 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-base font-bold">Vibify AI</h1>
              <p className="text-[10px] text-muted-foreground">Big questions. Fresh ideas. Your vibe.</p>
            </div>
          </div>
          {messages.length > 0 && (
            <button onClick={clearHistory} disabled={isLoading || isClearing || historyLoading} aria-label="Clear conversation" className="p-2 rounded-xl hover:bg-accent/60 transition-colors active:scale-95 disabled:opacity-30">
              <Trash2 className="w-4 h-4 text-muted-foreground" />
            </button>
          )}
        </div>

        {/* Messages */}
        <div className="flex-1 min-h-0 overflow-y-auto px-2" aria-label="Conversation" aria-busy={isLoading || historyLoading}
          onScroll={event => { const el = event.currentTarget; followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100; }}>
          {historyLoading && <p role="status" className="text-sm text-muted-foreground text-center py-6">Loading your conversation…</p>}
          {!historyLoading && messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center">
              <motion.div initial={reducedMotion ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary/20 to-amber-300/20 flex items-center justify-center floating-card-static">
                <Sparkles className="w-8 h-8 text-primary" />
              </motion.div>
              <motion.div initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }}>
                <h2 className="text-xl font-semibold mb-1">How can I help today?</h2>
                <p className="text-sm text-muted-foreground">Let's figure it out, make something, or spark an idea.</p>
              </motion.div>
              <motion.div initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} className="flex flex-wrap gap-2 justify-center mt-4">
                {["Help me write a caption", "Explain quantum computing simply", "Help me debug my code", "Plan a quick dinner"].map((q) => (
                  <button key={q} onClick={() => { setInput(q); inputRef.current?.focus(); }}
                    className="px-3 py-2 text-xs floating-card rounded-2xl text-muted-foreground">{q}</button>
                ))}
              </motion.div>
            </div>
          ) : (
            <div className="space-y-3">
              <AnimatePresence>
                {messages.map((msg, i) => (
                  <motion.div key={msg.id || i} data-chat-role={msg.role} initial={reducedMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                    className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                    {msg.role === "assistant" && (
                      <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-primary to-amber-300 flex items-center justify-center shrink-0 mt-1">
                        <Bot className="w-3.5 h-3.5 text-primary-foreground" />
                      </div>
                    )}
                    <div className={`min-w-0 max-w-[85%] md:max-w-[80%] break-words rounded-2xl px-4 py-3 text-sm ${msg.role === "user" ? "btn-primary-glass text-primary-foreground rounded-br-md" : "floating-card-static rounded-bl-md"}`}>
                      {msg.role === "assistant" ? (
                        <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-1 prose-headings:my-2 prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 prose-code:text-primary prose-pre:bg-background/50 prose-pre:border prose-pre:border-border/30">
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </div>
                      ) : <span className="whitespace-pre-wrap">{msg.content}</span>}
                    </div>
                    {msg.role === "user" && (
                      <div className="w-7 h-7 rounded-xl bg-accent flex items-center justify-center shrink-0 mt-1">
                        <User className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
              {isLoading && messages[messages.length - 1]?.role !== "assistant" && (
                <div className="flex gap-3">
                  <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-primary to-amber-300 flex items-center justify-center shrink-0">
                    <Bot className="w-3.5 h-3.5 text-primary-foreground" />
                  </div>
                  <div role="status" aria-label="Vibify AI is thinking" className="floating-card-static rounded-2xl rounded-bl-md px-4 py-3 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground motion-safe:animate-bounce [animation-delay:0ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground motion-safe:animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground motion-safe:animate-bounce [animation-delay:300ms]" />
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Input */}
        <div className="mt-4 shrink-0">
          {configured === false && !historyLoading && (
            <p role="status" className="floating-card-static rounded-2xl px-4 py-3 mb-3 text-sm text-muted-foreground">
              Vibify AI is not connected yet. Replies will be available once the app owner connects an AI provider.
            </p>
          )}
          {error && (
            <div role="alert" className="floating-card-static rounded-2xl px-4 py-3 mb-3 text-sm flex items-center justify-between gap-3">
              <p>{error}</p>
              {(historyFailed || (input.trim() && configured !== false)) && <button
                onClick={historyFailed ? reloadHistory : send} disabled={isLoading || isClearing}
                className="flex items-center gap-1 text-primary shrink-0 disabled:opacity-30">
                <RotateCcw className="w-3.5 h-3.5" />{historyFailed ? "Reload" : "Retry"}
              </button>}
            </div>
          )}
          <div className="flex items-end gap-2 floating-card-static px-4 py-3">
            <textarea ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              placeholder="Ask Vibify AI anything..." aria-label="Message Vibify AI" maxLength={10000} disabled={historyLoading || isLoading || isClearing} rows={1}
              className="flex-1 bg-transparent text-sm outline-none resize-none placeholder:text-muted-foreground/50 max-h-[120px]" style={{ minHeight: "24px" }} />
            <button onClick={isLoading ? stop : send} aria-label={isLoading ? "Stop reply" : "Send message"}
              disabled={!isLoading && (!input.trim() || isClearing || historyLoading || historyFailed || configured === false)}
              className="w-9 h-9 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 disabled:opacity-30 transition-all active:scale-90">
              {isLoading ? <Square className="w-3.5 h-3.5" /> : <Send className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground/40 text-center mt-2">Vibify AI can make mistakes. Verify important information.</p>
        </div>
      </div>
    </AppLayout>
  );
};

export default AiChat;
