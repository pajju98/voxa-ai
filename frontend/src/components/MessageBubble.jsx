import { useState, useMemo } from 'react';
import { User, Bot, Copy, Check, ExternalLink, Volume2, RotateCcw } from 'lucide-react';
import { formatTime, parseMessageContent, formatInlineText } from '../utils/formatters.js';

export default function MessageBubble({
  message,
  isLast = false,
  onRegenerate,
  onSpeak,
  isSpeakingThis = false,
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';
  const isAssistant = message.role === 'assistant';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text:', err);
    }
  };

  const parsedBlocks = useMemo(() => {
    return parseMessageContent(message.content);
  }, [message.content]);

  // Extract sources and executed action if any exist in metadata
  const sources = message.metadata?.sources || [];
  const action = message.metadata?.action || message.metadata?.command || null;

  return (
    <div
      className={`group flex gap-3 px-4 py-3 transition-colors duration-200 ${
        isUser ? 'justify-end' : 'justify-start'
      }`}
    >
      {/* Assistant avatar on the left */}
      {isAssistant && (
        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-tr from-purple-600 to-blue-500 flex items-center justify-center text-white shadow-md shadow-purple-500/20">
          <Bot className="w-4 h-4" />
        </div>
      )}

      {/* Message bubble card */}
      <div
        className={`relative max-w-[85%] md:max-w-[75%] rounded-2xl p-4 shadow-sm transition-all duration-200 ${
          isUser
            ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white rounded-tr-xs'
            : message.metadata?.isError
            ? 'bg-red-950/40 border border-red-800/50 text-red-200 rounded-tl-xs'
            : 'bg-[#181824] dark:bg-[#181824] border border-[#262638] text-zinc-100 rounded-tl-xs'
        }`}
      >
        {/* Message body content */}
        <div className="space-y-2 text-sm leading-relaxed break-words">
          {parsedBlocks.map((block, idx) => {
            if (block.type === 'code') {
              return (
                <div
                  key={idx}
                  className="my-2 rounded-lg bg-black/60 border border-white/10 p-3 overflow-x-auto text-xs font-mono text-purple-200"
                >
                  {block.language && (
                    <div className="text-[10px] uppercase text-zinc-400 font-semibold mb-1 pb-1 border-b border-white/10">
                      {block.language}
                    </div>
                  )}
                  <pre>
                    <code>{block.content}</code>
                  </pre>
                </div>
              );
            }

            if (block.type === 'break') {
              return <div key={idx} className="h-1" />;
            }

            // Paragraph with inline elements
            const inlineSegments = formatInlineText(block.content);
            return (
              <p key={idx} className="inline-block w-full">
                {inlineSegments.map((seg, sIdx) => {
                  if (seg.type === 'bold') {
                    return (
                      <strong key={sIdx} className="font-semibold text-white">
                        {seg.content}
                      </strong>
                    );
                  }
                  if (seg.type === 'inlineCode') {
                    return (
                      <code
                        key={sIdx}
                        className="px-1.5 py-0.5 rounded bg-black/40 text-purple-300 font-mono text-xs"
                      >
                        {seg.content}
                      </code>
                    );
                  }
                  if (seg.type === 'link') {
                    return (
                      <a
                        key={sIdx}
                        href={seg.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline text-blue-400 hover:text-blue-300 transition-colors inline-flex items-center gap-0.5"
                      >
                        {seg.content}
                        <ExternalLink className="w-3 h-3 inline" />
                      </a>
                    );
                  }
                  return <span key={sIdx}>{seg.content}</span>;
                })}
              </p>
            );
          })}
        </div>

        {/* Action quick link (if open_url or app_open was triggered) */}
        {action?.type === 'open_url' && action?.url && (
          <div className="mt-2.5">
            <a
              href={action.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-xs font-medium text-purple-300 transition-colors"
            >
              <span>Open {action.label || 'Link'}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {/* Web Search Sources list if available */}
        {sources && sources.length > 0 && (
          <div className="mt-3 pt-3 border-t border-white/10">
            <div className="text-xs font-medium text-zinc-400 mb-2 flex items-center gap-1">
              <span>Sources:</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {sources.map((src, sIdx) => (
                <a
                  key={sIdx}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 p-2 rounded-lg bg-black/30 hover:bg-black/50 border border-white/5 hover:border-purple-500/40 text-xs text-zinc-300 transition-all truncate"
                >
                  <span className="truncate">{src.title || src.url}</span>
                  <ExternalLink className="w-3 h-3 text-purple-400 flex-shrink-0" />
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Footer: timestamp + action buttons */}
        <div
          className={`mt-2 flex items-center justify-between text-[11px] ${
            isUser ? 'text-white/70' : 'text-zinc-500'
          }`}
        >
          <span>{formatTime(message.created_at)}</span>

          <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
            {/* Speak message aloud button */}
            {isAssistant && onSpeak && (
              <button
                type="button"
                onClick={() => onSpeak(message.content)}
                title={isSpeakingThis ? 'Speaking...' : 'Listen to this response'}
                className={`p-1 rounded hover:bg-white/10 transition-colors ${
                  isSpeakingThis ? 'text-purple-400 animate-pulse' : ''
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Copy button */}
            <button
              type="button"
              onClick={handleCopy}
              title="Copy message"
              className="p-1 rounded hover:bg-white/10 transition-colors"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-green-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>

            {/* Regenerate button (last assistant message only) */}
            {isAssistant && isLast && onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                title="Regenerate response"
                className="p-1 rounded hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* User avatar on the right */}
      {isUser && (
        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-300">
          <User className="w-4 h-4" />
        </div>
      )}
    </div>
  );
}
