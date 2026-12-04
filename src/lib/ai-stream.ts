export type ChatMessage = { id?: string; role: 'user' | 'assistant'; content: string };

export async function readAiReply(response: Response, onDelta: (text: string) => void): Promise<ChatMessage[]> {
  if (!response.body) throw new Error('No reply arrived. Please try again.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const parseLine = (line: string): ChatMessage[] | undefined => {
    if (!line.startsWith('data:')) return;
    const event = JSON.parse(line.slice(5).trim());
    if (event.type === 'error') throw new Error(event.error || 'The reply was interrupted. Please try again.');
    if (event.type === 'delta' && typeof event.content === 'string') onDelta(event.content);
    if (event.type === 'complete') {
      const pair = event.messages;
      if (!Array.isArray(pair) || pair.length !== 2 || pair[0]?.role !== 'user' || pair[1]?.role !== 'assistant'
        || pair.some(message => typeof message.content !== 'string' || !message.content.trim())) {
        throw new Error('The reply could not be read. Please try again.');
      }
      return pair;
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      if (buffer.length > 300000) throw new Error('The reply was too long. Please try a shorter question.');
      let newline: number;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
        const complete = parseLine(line);
        if (complete) return complete;
      }
      if (done) {
        const complete = parseLine(buffer);
        if (complete) return complete;
        throw new Error('The reply was interrupted before it was saved. Please try again.');
      }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
