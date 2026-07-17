"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  tools_used?: string[];
};

const SUGGESTIONS = [
  "Prep me for this interview",
  "Why am I a good fit here?",
  "Draft a cold outreach email",
  "Summarize this JD in 5 bullets",
];

function formatTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

type Props = {
  jobId: string;
  active: boolean;
};

export function ChatPanel({ jobId, active }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingSec, setLoadingSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const scrollToBottom = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const loadMessages = useCallback(async () => {
    const res = await fetch(`/api/jobs/${jobId}/chat`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Failed to load chat");
    setMessages(data.messages ?? []);
  }, [jobId]);

  useEffect(() => {
    if (!active) return;
    loadMessages().catch((e) => setError(String(e)));
  }, [active, loadMessages]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading, scrollToBottom]);

  useEffect(() => {
    if (loading) {
      setLoadingSec(0);
      timerRef.current = setInterval(() => setLoadingSec((s) => s + 1), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [loading]);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || loading) return;

      setError(null);
      setPendingMessage(null);
      setLoading(true);

      const optimistic: Message = {
        id: `tmp-${Date.now()}`,
        role: "user",
        content: trimmed,
        created_at: new Date().toISOString(),
      };
      setMessages((m) => [...m, optimistic]);
      setInput("");

      try {
        const res = await fetch(`/api/jobs/${jobId}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Chat failed");

        await loadMessages();
      } catch (e) {
        setError(String(e));
        setPendingMessage(trimmed);
        setMessages((m) => m.filter((msg) => msg.id !== optimistic.id));
        setInput(trimmed);
      } finally {
        setLoading(false);
      }
    },
    [jobId, loading, loadMessages]
  );

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  }

  const showSuggestions = messages.length === 0 && !loading;

  return (
    <div className="flex h-[min(70vh,640px)] flex-col rounded-lg border border-ink/10 bg-white/60 shadow-sm backdrop-blur-sm">
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {messages.length === 0 && !loading && (
          <p className="py-8 text-center text-sm text-ink-muted">
            Ask anything about this role — fit, prep, outreach, or the JD.
          </p>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
          >
            {msg.role === "assistant" && msg.tools_used && msg.tools_used.length > 0 && (
              <p className="mb-1 text-xs text-ink-muted/70">
                🔧 used {msg.tools_used.join(", ")}
              </p>
            )}
            <div
              className={`max-w-[92%] rounded-lg px-3 py-2 text-sm sm:max-w-[85%] ${
                msg.role === "user"
                  ? "bg-accent text-white"
                  : "border border-ink/10 bg-white text-ink"
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
            </div>
            <span className="mt-1 text-[10px] text-ink-muted/60">
              {formatTime(msg.created_at)}
            </span>
          </div>
        ))}

        {loading && (
          <p className="text-sm text-ink-muted">
            thinking… {loadingSec > 0 ? `${loadingSec}s` : ""}
          </p>
        )}

        <div ref={bottomRef} />
      </div>

      <div className="border-t border-ink/10 p-3 sm:p-4">
        {showSuggestions && (
          <div className="mb-3 flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void send(s)}
                className="rounded-full border border-ink/15 bg-white px-3 py-1 text-xs text-ink hover:bg-surface-muted"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-red-700">
            <span>{error}</span>
            {pendingMessage && (
              <button
                type="button"
                onClick={() => void send(pendingMessage)}
                className="underline"
              >
                Retry
              </button>
            )}
          </div>
        )}

        <div className="flex gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={loading}
            rows={2}
            placeholder="Message… (Enter to send, Shift+Enter for newline)"
            className="min-h-[2.5rem] flex-1 resize-none rounded-md border border-ink/15 bg-white px-3 py-2 text-sm text-ink disabled:opacity-50"
          />
          <button
            type="button"
            disabled={loading || !input.trim()}
            onClick={() => void send(input)}
            className="self-end rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
