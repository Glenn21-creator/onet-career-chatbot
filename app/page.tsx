"use client";

import { useEffect, useRef, useState } from "react";

// One chat message. `source` is the O*NET citation on an assistant reply.
type Msg = { role: "user" | "assistant"; content: string; source?: string };

// One saved chat as the activity pane lists it.
type ConversationSummary = { id: string; title: string; updatedAt: string };

const EXAMPLES = [
  "What does a data analyst do?",
  "What skills do I need to become a nurse?",
  "Careers for someone who likes working outdoors?",
];

// Split the saved chats into Today / Yesterday / Earlier for the pane.
function groupHistory(items: ConversationSummary[]) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const groups: { group: string; items: ConversationSummary[] }[] = [
    { group: "Today", items: [] },
    { group: "Yesterday", items: [] },
    { group: "Earlier", items: [] },
  ];
  for (const it of items) {
    const t = new Date(it.updatedAt).getTime();
    if (t >= startOfToday) groups[0].items.push(it);
    else if (t >= startOfYesterday) groups[1].items.push(it);
    else groups[2].items.push(it);
  }
  return groups.filter((g) => g.items.length > 0);
}

function Logo() {
  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-onaccent">
      C
    </div>
  );
}
function Icon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d={d} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
const SEND = "M12 19V5M12 5l-6 6M12 5l6 6";
const PLUS = "M12 5v14M5 12h14";
const MENU = "M4 6h16M4 12h16M4 18h16";
const CHEVRON_R = "m9 6 6 6-6 6";
const CHEVRON_L = "m15 6-6 6 6 6";
const CLOSE = "M6 6l12 12M18 6 6 18";

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [expanded, setExpanded] = useState(false); // desktop history pane
  const [mobileOpen, setMobileOpen] = useState(false); // mobile history drawer
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [grouped, setGrouped] = useState<{ group: string; items: ConversationSummary[] }[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastAnswerRef = useRef<HTMLDivElement | null>(null);
  const clientIdRef = useRef<string | null>(null);
  const requestSeq = useRef(0); // bumps on every send/switch, to drop stale replies

  // When an answer arrives, bring its START into view so the user reads from the
  // top. Otherwise (sending a question, or the typing dots) scroll to the bottom.
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (status === "idle" && last?.role === "assistant" && lastAnswerRef.current) {
      lastAnswerRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, status]);

  // Give this browser a stable anonymous id (no login yet), then load its chats.
  useEffect(() => {
    let id = localStorage.getItem("cc_client_id");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("cc_client_id", id);
    }
    clientIdRef.current = id;
    refreshHistory();
  }, []);

  // Fetch this browser's saved chats for the activity pane.
  async function refreshHistory() {
    const cid = clientIdRef.current;
    if (!cid) return;
    try {
      const res = await fetch("/api/conversations", { headers: { "x-client-id": cid } });
      if (!res.ok) return;
      const data = await res.json();
      setGrouped(groupHistory(data.conversations ?? []));
    } catch {
      // A failed history load is not worth interrupting the chat for.
    }
  }

  // Talk to our own server, which talks to OpenRouter. The browser never sees the key.
  async function callApi(question: string) {
    const seq = ++requestSeq.current;
    setStatus("sending");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: question,
          clientId: clientIdRef.current,
          conversationId,
        }),
      });
      if (!res.ok) throw new Error("request failed");
      const data = await res.json();
      // If the user started or opened another chat while this was in flight,
      // drop the stale reply so it cannot land in the wrong thread.
      if (seq !== requestSeq.current) return;
      setMessages((m) => [
        ...m,
        { role: "assistant", content: data.reply ?? "No reply.", source: data.source },
      ]);
      if (data.conversationId) setConversationId(data.conversationId);
      setStatus("idle");
      refreshHistory();
    } catch {
      if (seq !== requestSeq.current) return;
      setStatus("error");
    }
  }

  function send(text: string) {
    const q = text.trim();
    if (!q || status === "sending") return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: q }]);
    callApi(q);
  }

  // Resend the last question without adding it to the thread again.
  function retry() {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) callApi(lastUser.content);
  }

  function newChat() {
    requestSeq.current++; // invalidate any in-flight reply
    setMessages([]);
    setStatus("idle");
    setInput("");
    setConversationId(null);
    setMobileOpen(false);
  }

  // Open a saved chat from the pane: load its messages back into the thread.
  async function openConversation(id: string) {
    const cid = clientIdRef.current;
    if (!cid) return;
    const seq = ++requestSeq.current; // invalidate any in-flight reply before switching
    setMobileOpen(false);
    try {
      const res = await fetch(`/api/conversations?id=${encodeURIComponent(id)}`, {
        headers: { "x-client-id": cid },
      });
      if (!res.ok) return;
      const data = await res.json();
      // A newer action (another open, or New chat) superseded this one.
      if (seq !== requestSeq.current) return;
      setMessages(data.messages ?? []);
      setConversationId(id);
      setStatus("idle");
    } catch {
      // Ignore; the current chat stays on screen.
    }
  }

  const started = messages.length > 0;

  const historyPanel = (
    <div className="flex h-full flex-col p-3">
      <button
        onClick={newChat}
        className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-semibold text-ink hover:bg-rail"
      >
        <Icon d={PLUS} /> New chat
      </button>
      <div className="mt-2 flex-1 overflow-y-auto">
        {grouped.length === 0 ? (
          <p className="px-2 pt-6 text-[13px] leading-relaxed text-muted">
            Your chats will appear here once you ask a question.
          </p>
        ) : (
          grouped.map((g) => (
            <div key={g.group}>
              <p className="px-2 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                {g.group}
              </p>
              {g.items.map((it) => (
                <button
                  key={it.id}
                  onClick={() => openConversation(it.id)}
                  className={`block w-full truncate rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-rail ${
                    it.id === conversationId ? "bg-rail font-medium text-ink" : "text-muted"
                  }`}
                >
                  {it.title}
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh w-full">
      {/* Desktop history pane: collapsed rail by default, expandable. */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-line bg-surface transition-[width] md:flex ${
          expanded ? "w-72" : "w-16"
        }`}
      >
        {expanded ? (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between p-3">
              <div className="flex items-center gap-2">
                <Logo />
                <span className="text-sm font-semibold">CareerCompass</span>
              </div>
              <button
                aria-label="Collapse history"
                onClick={() => setExpanded(false)}
                className="rounded-md p-1 text-muted hover:bg-rail"
              >
                <Icon d={CHEVRON_L} />
              </button>
            </div>
            <div className="min-h-0 flex-1">{historyPanel}</div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-5 py-4">
            <Logo />
            <button
              aria-label="New chat"
              onClick={newChat}
              className="rounded-full p-2 text-muted hover:bg-rail"
            >
              <Icon d={PLUS} />
            </button>
            <button
              aria-label="Expand history"
              onClick={() => setExpanded(true)}
              className="rounded-full p-2 text-muted hover:bg-rail"
            >
              <Icon d={CHEVRON_R} />
            </button>
          </div>
        )}
      </aside>

      {/* Mobile history drawer. */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 bg-surface shadow-xl">
            <div className="flex items-center justify-between p-3">
              <div className="flex items-center gap-2">
                <Logo />
                <span className="text-sm font-semibold">CareerCompass</span>
              </div>
              <button
                aria-label="Close history"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1 text-muted hover:bg-rail"
              >
                <Icon d={CLOSE} />
              </button>
            </div>
            {historyPanel}
          </aside>
        </div>
      )}

      {/* Main column. */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar. */}
        <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3 md:hidden">
          <button aria-label="Open history" onClick={() => setMobileOpen(true)} className="text-ink">
            <Icon d={MENU} className="h-6 w-6" />
          </button>
          <span className="text-base font-semibold">CareerCompass</span>
          <button aria-label="New chat" onClick={newChat} className="text-muted">
            <Icon d={PLUS} className="h-6 w-6" />
          </button>
        </header>

        {/* Scrollable area: welcome when empty, otherwise the thread. */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!started ? (
            <div className="flex h-full flex-col items-center justify-center px-6 py-10">
              <h1 className="text-center text-2xl font-semibold md:text-3xl">Explore any U.S. career</h1>
              <p className="mt-3 max-w-sm text-center text-muted">
                Answers come only from official O*NET data.
              </p>
              <div className="mt-6 flex w-full max-w-md flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    onClick={() => send(ex)}
                    className="rounded-xl border border-line bg-surface px-4 py-3 text-left text-sm text-ink hover:bg-rail sm:text-center"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-3xl px-4 py-8">
              <div className="flex flex-col gap-5" role="log" aria-live="polite" aria-label="Conversation">
                {messages.map((m, i) => {
                  const isLast = i === messages.length - 1;
                  if (m.role === "user") {
                    return (
                      <div key={i} className="flex justify-end">
                        <div className="max-w-[80%] rounded-2xl bg-accent px-4 py-3 text-onaccent">
                          <span className="sr-only">You said: </span>
                          {m.content}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={i}
                      ref={isLast ? lastAnswerRef : undefined}
                      className="flex flex-col items-start gap-1.5"
                    >
                      <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl border border-line bg-surface px-4 py-3 text-ink">
                        <span className="sr-only">CareerCompass said: </span>
                        {m.content}
                      </div>
                      {m.source && (
                        <p className="pl-1 text-[13px] text-muted">
                          &bull; Based on O*NET: {m.source}
                        </p>
                      )}
                    </div>
                  );
                })}

                {status === "sending" && (
                  <div
                    className="flex w-fit items-center gap-1.5 rounded-2xl border border-line bg-surface px-5 py-4 text-muted"
                    role="status"
                    aria-label="Assistant is typing"
                  >
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current [animation-delay:300ms]" />
                  </div>
                )}

                {status === "error" && (
                  <div
                    className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-errorbg px-4 py-3"
                    role="alert"
                  >
                    <p className="text-sm text-ink">
                      We could not reach the service. Your question is still here, nothing was lost.
                    </p>
                    <button
                      onClick={retry}
                      className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-onaccent hover:bg-accent-ink"
                    >
                      Retry
                    </button>
                  </div>
                )}

                <div ref={endRef} />
              </div>
            </div>
          )}
        </div>

        {/* Input bar, always pinned at the bottom of the column. */}
        <div className="shrink-0">
          <div className="mx-auto w-full max-w-3xl px-4 pb-5 pt-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
              className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 pl-4 shadow-sm focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/40"
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                rows={1}
                placeholder="Ask about a career..."
                className="max-h-32 flex-1 resize-none bg-transparent py-2 text-ink placeholder:text-muted focus:outline-none"
              />
              <button
                type="submit"
                disabled={status === "sending" || !input.trim()}
                aria-label="Send"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-onaccent hover:bg-accent-ink disabled:opacity-40"
              >
                <Icon d={SEND} />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
