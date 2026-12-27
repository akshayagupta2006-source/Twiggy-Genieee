import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  History,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  AgentTraceView,
  ConversationMessageView,
  ConversationSummary,
  ExecutedToolCallRecord,
} from '../types/commerce';
import { GenieMascot, type GenieMood } from './GenieMascot';

export interface LiveToolActivity {
  id: string;
  name: string;
  status: 'running' | 'allowed' | 'blocked' | 'error';
  policyDecision?: string;
  latencyMs?: number;
  summary?: string;
  args?: Record<string, unknown>;
}

interface GenieChatPanelProps {
  isAuthenticated: boolean;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  messages: ConversationMessageView[];
  traces: AgentTraceView[];
  streamingReply: string;
  liveToolSteps: LiveToolActivity[];
  mood: GenieMood;
  isStreaming: boolean;
  error: string | null;
  onSendMessage: (message: string) => void;
  onStopStreaming: () => void;
  onSelectConversation: (conversationId: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (conversationId: string) => void;
  onOpenAuth: () => void;
}

const STARTER_PROMPTS = [
  'Find top veg dishes under ₹300 in my city',
  'Show me a Jain-friendly menu near me',
  'Preview my current cart order',
  'Order from Chaat Hub 1, Mysore Masala Dosa',
];

function policyBadgeStyle(decision: string | null | undefined): string {
  if (!decision) return 'bg-[#F3ECE1] text-[#5E574E]';
  if (decision === 'ALLOW') return 'bg-[#E8F5EE] text-[#1E7B4E]';
  if (decision.includes('SANITIZED') || decision.includes('INJECTION')) {
    return 'bg-[#FFF4E2] text-[#9C5700]';
  }
  return 'bg-[#FDECEC] text-[#C83232]';
}

export function GenieChatPanel({
  isAuthenticated,
  conversations,
  activeConversationId,
  messages,
  traces,
  streamingReply,
  liveToolSteps,
  mood,
  isStreaming,
  error,
  onSendMessage,
  onStopStreaming,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onOpenAuth,
}: GenieChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<'chat' | 'traces' | 'history'>('chat');
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) {
      return;
    }
    setDraft('');
    onSendMessage(trimmed);
  };

  return (
    <section
      aria-labelledby="genie-heading"
      className="flex flex-col overflow-hidden rounded-3xl border border-[#E4DBCD] bg-[#FFFDF9] shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4DBCD] bg-[#FAF6F0]/80 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <div className="relative">
            {isStreaming && (
              <motion.span
                aria-hidden="true"
                animate={{ rotate: 360 }}
                transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
                className="absolute -inset-1 rounded-full border border-dashed border-[#F9571F]/60"
              />
            )}
            <GenieMascot mood={mood} size={46} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 id="genie-heading" className="font-display text-lg font-semibold text-[#1E1B18]">
                Genie Concierge
              </h2>
              {isStreaming && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF0E9] px-2 py-0.5 text-[10px] font-semibold text-[#F9571F]">
                  <span className="flex items-end gap-0.5">
                    {[0, 1, 2].map((bar) => (
                      <motion.span
                        key={bar}
                        animate={{ height: ['4px', '10px', '4px'] }}
                        transition={{ duration: 0.7, repeat: Infinity, delay: bar * 0.15 }}
                        className="w-0.5 rounded-full bg-[#F9571F]"
                      />
                    ))}
                  </span>
                  Live
                </span>
              )}
            </div>
            <p className="text-xs text-[#5E574E]">
              Live SSE Gemini agent connected to authenticated `/mcp`
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-2xl bg-[#F3ECE1] p-1">
          {(
            [
              { id: 'chat', label: 'Chat' },
              { id: 'traces', label: `MCP Traces (${traces.length})`, icon: 'activity' },
              { id: 'history', label: `History (${conversations.length})`, icon: 'history' },
            ] as const
          ).map((tab) => {
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`relative inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active ? 'text-[#1E1B18]' : 'text-[#5E574E] hover:text-[#1E1B18]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="genie-subtab-pill"
                    transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                    className="absolute inset-0 rounded-xl bg-[#FFFDF9] shadow-xs"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1">
                  {'icon' in tab && tab.icon === 'activity' && (
                    <Activity className="h-3.5 w-3.5 text-[#F9571F]" />
                  )}
                  {'icon' in tab && tab.icon === 'history' && <History className="h-3.5 w-3.5" />}
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {!isAuthenticated ? (
        <div className="flex flex-col items-center justify-center p-10 text-center">
          <GenieMascot mood="idle" size={68} />
          <h3 className="font-display mt-4 text-xl font-semibold text-[#1E1B18]">
            Sign in to unlock Twiggy Genie
          </h3>
          <p className="mt-1.5 max-w-md text-sm text-[#5E574E]">
            Genie binds every MCP tool execution, dietary guardrail, and cart mutation to your
            authenticated profile.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-5 rounded-full bg-[#F9571F] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#DC420E]"
          >
            Sign In or Create Account
          </button>
        </div>
      ) : activeSubTab === 'history' ? (
        <div className="flex-1 space-y-3 p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5E574E]">
              Saved Conversations
            </h3>
            <button
              type="button"
              onClick={() => {
                onNewConversation();
                setActiveSubTab('chat');
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1B18] px-3 py-1.5 text-xs font-semibold text-[#FAF6F0] hover:bg-[#F9571F]"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              New Chat
            </button>
          </div>

          {conversations.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[#E4DBCD] p-6 text-center text-xs text-[#5E574E]">
              No past conversations yet. Start chatting with Genie!
            </p>
          ) : (
            <ul className="space-y-2">
              {conversations.map((conv) => (
                <li
                  key={conv.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                    activeConversationId === conv.id
                      ? 'border-[#F9571F] bg-[#FFF0E9]/60'
                      : 'border-[#E4DBCD] bg-[#FAF6F0]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      setActiveSubTab('chat');
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-semibold text-[#1E1B18]">
                      {conv.title || 'Untitled conversation'}
                    </p>
                    <p className="font-mono text-[11px] text-[#5E574E]">
                      {new Date(conv.updatedAt).toLocaleString()}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.id)}
                    aria-label={`Delete conversation ${conv.title ?? conv.id}`}
                    className="rounded-lg p-1.5 text-[#5E574E] hover:bg-[#FDECEC] hover:text-[#C83232]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : activeSubTab === 'traces' ? (
        <div className="max-h-[540px] flex-1 space-y-2.5 overflow-y-auto p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5E574E]">
              Persisted MCP Tool &amp; Policy Execution Log
            </p>
            {activeConversationId && (
              <span className="font-mono text-[11px] text-[#5E574E]">
                Session: {activeConversationId.slice(0, 10)}…
              </span>
            )}
          </div>

          {traces.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E4DBCD] p-8 text-center text-xs text-[#5E574E]">
              Send a message to Genie to inspect live MCP tool calls, latencies, and security
              decisions here.
            </div>
          ) : (
            traces.map((trace) => {
              const expanded = expandedTraceId === trace.id;
              return (
                <div
                  key={trace.id}
                  className="overflow-hidden rounded-2xl border border-[#E4DBCD] bg-[#FAF6F0]"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedTraceId(expanded ? null : trace.id)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#5E574E]" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#5E574E]" />
                      )}
                      <span className="truncate font-mono text-xs font-semibold text-[#1E1B18]">
                        {trace.toolName ?? 'agent_guard'}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${policyBadgeStyle(
                          trace.policyDecision,
                        )}`}
                      >
                        {trace.policyDecision ?? 'INFO'}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[#5E574E]">
                      {trace.latencyMs != null ? `${trace.latencyMs}ms` : ''}
                    </span>
                  </button>

                  {trace.errorMessage && (
                    <div className="border-t border-[#E4DBCD] bg-[#FDECEC]/60 px-3.5 py-1.5 text-[11px] text-[#C83232]">
                      {trace.errorMessage}
                    </div>
                  )}

                  {expanded && (
                    <div className="space-y-2 border-t border-[#E4DBCD] bg-[#FFFDF9] p-3 font-mono text-[11px] text-[#1E1B18]">
                      {trace.toolInput && (
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-[#5E574E]">
                            Input
                          </div>
                          <pre className="mt-1 overflow-x-auto rounded-lg bg-[#FAF6F0] p-2">
                            {JSON.stringify(trace.toolInput, null, 2)}
                          </pre>
                        </div>
                      )}
                      {trace.toolOutput && (
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-[#5E574E]">
                            Output
                          </div>
                          <pre className="mt-1 overflow-x-auto rounded-lg bg-[#FAF6F0] p-2">
                            {JSON.stringify(trace.toolOutput, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <>
          {/* Messages viewport */}
          <div
            className="max-h-[460px] min-h-[300px] flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5"
            aria-live="polite"
          >
            {messages.length === 0 && !isStreaming && (
              <div className="space-y-4 py-4">
                <div className="rounded-2xl border border-[#E4DBCD] bg-[#FAF6F0] p-4 text-sm text-[#5E574E]">
                  Ask Genie to discover dishes matching your diet &amp; allergens, edit your cart in
                  plain English, preview totals before confirmation, or track orders.
                </div>
                <div className="flex flex-wrap gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <motion.button
                      key={prompt}
                      type="button"
                      whileHover={{ scale: 1.02, y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => onSendMessage(prompt)}
                      className="rounded-full border border-[#E4DBCD] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#1E1B18] transition hover:border-[#F9571F] hover:bg-[#FFF0E9]"
                    >
                      {prompt}
                    </motion.button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              const isUser = msg.role === 'USER';
              const meta = msg.metadata as
                | {
                    safetyWarnings?: string[];
                  }
                | null
                | undefined;
              const calls = (msg.toolCalls ?? []) as ExecutedToolCallRecord[];

              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.22 }}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-[#1E1B18] text-[#FAF6F0]'
                        : 'border border-[#E4DBCD] bg-[#FAF6F0] text-[#1E1B18]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>

                    {!isUser && calls.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#E4DBCD] pt-2">
                        {calls.map((c, idx) => (
                          <span
                            key={`${msg.id}-tc-${idx}`}
                            title={c.summary}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${policyBadgeStyle(
                              c.policyDecision,
                            )}`}
                          >
                            <Wrench className="h-2.5 w-2.5" />
                            {c.name} · {c.policyDecision}
                          </span>
                        ))}
                      </div>
                    )}

                    {!isUser && meta?.safetyWarnings && meta.safetyWarnings.length > 0 && (
                      <div className="mt-2 space-y-1 rounded-xl border border-[#D9820B]/35 bg-[#FFF4E2] p-2 text-[11px] text-[#9C5700]">
                        {meta.safetyWarnings.map((w, idx) => (
                          <div key={idx} className="flex items-start gap-1.5">
                            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}

            {/* Live SSE streaming block */}
            <AnimatePresence>
              {isStreaming && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-2 rounded-2xl border border-[#F9571F]/35 bg-[#FFF0E9]/60 p-3.5"
                >
                  {liveToolSteps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {liveToolSteps.map((step) => (
                        <span
                          key={step.id}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                            step.status === 'running'
                              ? 'animate-pulse bg-[#FFFDF9] text-[#1E1B18]'
                              : policyBadgeStyle(step.policyDecision)
                          }`}
                        >
                          <Wrench className="h-2.5 w-2.5" />
                          {step.name}
                          {step.policyDecision ? ` · ${step.policyDecision}` : '…'}
                        </span>
                      ))}
                    </div>
                  )}

                  <p className="text-sm leading-relaxed whitespace-pre-wrap text-[#1E1B18]">
                    {streamingReply || 'Genie is inspecting menus and policy rules...'}
                    <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-[#F9571F]" />
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-[#C83232]/30 bg-[#FDECEC] px-3.5 py-2.5 text-xs font-medium text-[#C83232]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-[#E4DBCD] bg-[#FFFDF9] p-3 sm:p-4"
          >
            {activeConversationId && (
              <button
                type="button"
                onClick={onNewConversation}
                title="Start new conversation"
                aria-label="Start new conversation"
                className="rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] p-2.5 text-[#5E574E] hover:text-[#1E1B18]"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </button>
            )}
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask Genie: 'spicy veg under ₹300', 'make it 2', 'preview order'..."
              aria-label="Message Twiggy Genie"
              disabled={isStreaming}
              className="flex-1 rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none disabled:opacity-60"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E1B18] px-4 py-2.5 text-xs font-semibold text-white"
              >
                <Square className="h-3.5 w-3.5" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F9571F] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#DC420E] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            )}
          </form>
        </>
      )}
    </section>
  );
}
