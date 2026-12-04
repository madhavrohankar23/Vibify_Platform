import { useEffect, useRef, useState } from 'react';
import { request } from '@/lib/api';
import { readAiReply, type ChatMessage } from '@/lib/ai-stream';

export function useAiChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const active = useRef<AbortController | null>(null);
  const pending = useRef<{ text: string; id: string } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.abort(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoading(true); setHistoryFailed(false); setError('');
    request<{ data: ChatMessage[]; configured: boolean }>('/api/chat', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setMessages(result.data); setConfigured(result.configured); } })
      .catch(error => { if (!controller.signal.aborted) { setHistoryFailed(true); setError(error.message || 'Your conversation could not be loaded.'); } })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [reload]);

  const send = async () => {
    const text = input.trim();
    if (!text || active.current || historyLoading || historyFailed || configured === false) return;
    const controller = new AbortController(); active.current = controller;
    if (pending.current?.text !== text) pending.current = { text, id: crypto.randomUUID() };
    const before = messages;
    const question: ChatMessage = { role: 'user', content: text };
    setMessages([...before, question]); setInput(''); setError(''); setIsLoading(true);
    let answer = '';
    try {
      const response = await fetch('/api/chat', {
        method: 'POST', credentials: 'include', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Vibify-Request': '1' },
        body: JSON.stringify({ message: text, request_id: pending.current.id }),
      });
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new Event('vibify:unauthorized'));
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Vibify AI could not connect. Please try again.');
      }
      const pair = await readAiReply(response, content => {
        answer += content;
        if (mounted.current) setMessages([...before, question, { role: 'assistant', content: answer }]);
      });
      if (mounted.current) { setMessages([...before, ...pair]); pending.current = null; }
    } catch (error) {
      if (mounted.current) {
        setMessages(before); setInput(text);
        setError(controller.signal.aborted ? 'Stopped. Your question is ready to edit or resend.'
          : error instanceof Error ? error.message : 'The reply could not be completed. Please try again.');
      }
    } finally {
      if (active.current === controller) active.current = null;
      if (mounted.current) setIsLoading(false);
    }
  };
  const clearHistory = async () => {
    if (active.current || historyLoading || historyFailed) return;
    const controller = new AbortController(); active.current = controller; setIsClearing(true); setError('');
    try {
      await request('/api/chat', { method: 'DELETE', signal: controller.signal });
      if (mounted.current) { setMessages([]); pending.current = null; }
    } catch (error) { if (mounted.current) setError(error instanceof Error ? error.message : 'Could not clear history.'); }
    finally { active.current = null; if (mounted.current) setIsClearing(false); }
  };
  return { messages, input, setInput, isLoading, isClearing, historyLoading, historyFailed, configured, error, send, clearHistory,
    stop: () => active.current?.abort(), reloadHistory: () => setReload(value => value + 1) };
}
