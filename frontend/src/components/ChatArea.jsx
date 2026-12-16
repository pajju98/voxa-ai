import { useRef, useEffect, useState } from 'react';
import {
  Menu,
  Sparkles,
  Bot,
  Brain,
  Search,
  Clock,
  Code2,
  Mail,
  ChevronDown,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import AssistantOrb from './AssistantOrb.jsx';
import MessageBubble from './MessageBubble.jsx';
import ThinkingIndicator from './ThinkingIndicator.jsx';

const SUGGESTIONS = [
  {
    icon: Brain,
    title: 'Explain Concepts',
    prompt: 'Explain artificial intelligence and neural networks in simple terms.',
    gradient: 'from-purple-500/20 to-indigo-500/20 text-purple-400 border-purple-500/30',
  },
  {
    icon: Code2,
    title: 'Code & Debug',
    prompt: 'Write a Python function to find the longest palindromic substring with examples.',
    gradient: 'from-blue-500/20 to-cyan-500/20 text-blue-400 border-blue-500/30',
  },
  {
    icon: Search,
    title: 'Live Web Search',
    prompt: 'Search for the latest technology and AI breakthroughs today.',
    gradient: 'from-emerald-500/20 to-teal-500/20 text-emerald-400 border-emerald-500/30',
  },
  {
    icon: Mail,
    title: 'Draft an Email',
    prompt: 'Help me draft a professional follow-up email after a job interview.',
    gradient: 'from-amber-500/20 to-orange-500/20 text-amber-400 border-amber-500/30',
  },
  {
    icon: Clock,
    title: 'Time & Date',
    prompt: "What is today's date and the current time?",
    gradient: 'from-pink-500/20 to-rose-500/20 text-pink-400 border-pink-500/30',
  },
  {
    icon: Sparkles,
    title: 'Creative Writing',
    prompt: 'Write a short science-fiction story about an AI that learns to compose music.',
    gradient: 'from-violet-500/20 to-fuchsia-500/20 text-violet-400 border-violet-500/30',
  },
];

export default function ChatArea({
  onSpeakMessage,
  currentSpeakingText,
  isSpeaking,
  autoSpeak = true,
  onToggleAutoSpeak,
  isListening,
  onStartListening,
  onStopListening,
  onStopSpeaking,
}) {
  const {
    messages,
    isLoading,
    assistantState,
    currentConversation,
    toggleSidebar,
    sidebarOpen,
    sendMessage,
    regenerateResponse,
  } = useApp();

  const messagesEndRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Auto-scroll to bottom on new messages
  const scrollToBottom = (smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  };

  useEffect(() => {
    scrollToBottom(true);
  }, [messages, isLoading]);

  // Monitor scroll position to show/hide "Scroll to bottom" button
  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    const isUp = scrollHeight - scrollTop - clientHeight > 150;
    setShowScrollBottom(isUp);
  };

  const handleSuggestionClick = (prompt) => {
    sendMessage(prompt);
  };

  return (
    <div className="relative flex-1 flex flex-col h-full bg-[#0a0a0f] overflow-hidden">
      {/* Top Navigation Bar */}
      <header className="h-14 flex items-center justify-between px-4 border-b border-[#1e1e2e] bg-[#0d0d14]/90 backdrop-blur-md z-10">
        <div className="flex items-center gap-3">
          {!sidebarOpen && (
            <button
              type="button"
              onClick={toggleSidebar}
              title="Open sidebar"
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <div className="flex items-center gap-2">
            <AssistantOrb state={assistantState} size="sm" />
            <div>
              <h2 className="text-xs font-semibold text-white tracking-wide truncate max-w-[200px] sm:max-w-xs md:max-w-md">
                {currentConversation?.title || 'SmartVoice Assistant'}
              </h2>
              {assistantState !== 'idle' && (
                <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      assistantState === 'listening'
                        ? 'bg-red-400 animate-ping'
                        : assistantState === 'processing'
                        ? 'bg-amber-400 animate-pulse'
                        : assistantState === 'speaking'
                        ? 'bg-blue-400 animate-bounce'
                        : 'bg-emerald-400'
                    }`}
                  />
                  <span className="capitalize">
                    {assistantState === 'listening'
                      ? 'Listening...'
                      : assistantState === 'processing'
                      ? 'Thinking...'
                      : assistantState === 'speaking'
                      ? 'Speaking...'
                      : assistantState}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Header Controls: Stop AI Voice (active) + Always-visible Voice Mute Toggle */}
        <div className="flex items-center gap-2">
          {isSpeaking && onStopSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              title="Stop AI Voice immediately (Esc)"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-white shadow-md shadow-red-600/30 text-xs font-semibold transition-all animate-pulse"
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>Stop Voice</span>
            </button>
          )}

          {onToggleAutoSpeak && (
            <button
              type="button"
              onClick={onToggleAutoSpeak}
              title={autoSpeak ? 'AI Voice is ON (click to mute)' : 'AI Voice is Muted (click to unmute)'}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                autoSpeak
                  ? 'bg-purple-500/15 text-purple-300 border-purple-500/30 hover:bg-purple-500/25'
                  : 'bg-zinc-800/70 text-zinc-400 border-zinc-700 hover:text-white'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{autoSpeak ? 'Voice On' : 'Muted'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Scrollable Conversation Body */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-2 sm:px-4 py-6 scrollbar-thin scrollbar-thumb-zinc-800"
      >
        {messages.length === 0 ? (
          /* Welcome / Empty State Screen */
          <div className="max-w-3xl mx-auto h-full flex flex-col items-center justify-center text-center px-4 py-8">
            <button
              type="button"
              onClick={isListening ? onStopListening : onStartListening}
              title={isListening ? 'Tap to stop listening' : 'Tap orb to speak'}
              className="mb-5 transform hover:scale-105 active:scale-95 transition-transform duration-300 cursor-pointer focus:outline-hidden rounded-full"
            >
              <AssistantOrb state={assistantState} size="lg" />
            </button>
            <p className="text-[11px] font-medium uppercase tracking-widest text-purple-400/80 mb-3">
              {isListening ? 'Listening — Speak now' : 'Tap the orb or mic to speak'}
            </p>

            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight mb-2">
              Hello, I&apos;m{' '}
              <span className="bg-gradient-to-r from-purple-400 via-indigo-300 to-blue-400 bg-clip-text text-transparent">
                SmartVoice
              </span>
            </h1>
            <p className="text-sm text-zinc-400 max-w-md mb-8">
              Your conversational AI voice assistant. Speak or type your questions, search the live web, or perform smart actions.
            </p>

            {/* Suggestions Grid */}
            <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-left">
              {SUGGESTIONS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSuggestionClick(item.prompt)}
                    className="p-3.5 rounded-xl bg-[#14141e] hover:bg-[#1a1a28] border border-[#222234] hover:border-purple-500/40 transition-all text-left group active:scale-[0.99] shadow-sm"
                  >
                    <div className="flex items-center gap-2 mb-1.5">
                      <div className={`p-1.5 rounded-lg border ${item.gradient}`}>
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-xs font-semibold text-zinc-200 group-hover:text-purple-300 transition-colors">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 line-clamp-2 leading-relaxed">
                      {item.prompt}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* Message List */
          <div className="max-w-3xl mx-auto space-y-1">
            {messages.map((msg, index) => {
              const isLast = index === messages.length - 1;
              const isSpeakingThis = currentSpeakingText === msg.content;

              return (
                <MessageBubble
                  key={msg.id || index}
                  message={msg}
                  isLast={isLast}
                  onRegenerate={regenerateResponse}
                  onSpeak={onSpeakMessage}
                  isSpeakingThis={isSpeakingThis}
                />
              );
            })}

            {/* Thinking / Processing indicator */}
            {isLoading && (
              <div className="flex items-center gap-3 px-4 py-2">
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-purple-600 to-blue-500 flex items-center justify-center text-white shadow-md shadow-purple-500/20">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="rounded-2xl rounded-tl-xs bg-[#181824] border border-[#262638] shadow-sm">
                  <ThinkingIndicator />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Floating Scroll to Bottom Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          title="Scroll to bottom"
          className="absolute bottom-4 right-6 p-2 rounded-full bg-purple-600 hover:bg-purple-500 text-white shadow-lg shadow-purple-600/30 transition-all hover:scale-110 active:scale-95 z-20"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
