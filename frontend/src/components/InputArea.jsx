import { useState, useRef, useEffect } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Globe,
  Square,
  X,
  Volume2,
  VolumeX,
  Pause,
  Play,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import WaveformVisualizer from './WaveformVisualizer.jsx';

export default function InputArea({
  isListening,
  onStartListening,
  onStopListening,
  onSwitchToHDAudio,
  onClearSpeechError,
  speechTranscript,
  interimTranscript,
  audioLevel = 0,
  sttMode = 'auto',
  speechError,
  isSpeechSupported,
  isSpeaking,
  isSpeakingPaused,
  onStopSpeaking,
  onPauseSpeaking,
  onResumeSpeaking,
}) {
  const { sendMessage, isLoading, assistantState } = useApp();
  const [inputText, setInputText] = useState('');
  const [useSearch, setUseSearch] = useState(false);
  const textareaRef = useRef(null);

  // Auto-resize textarea based on content
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollH = textareaRef.current.scrollHeight;
      textareaRef.current.style.height = `${Math.min(scrollH, 120)}px`;
    }
  }, [inputText]);

  const handleSend = () => {
    const textToSend = inputText.trim();
    if (!textToSend || isLoading) return;

    // If currently listening, stop voice recognition
    if (isListening) {
      onStopListening();
    }

    sendMessage(textToSend, useSearch, false);
    setInputText('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleClear = () => {
    setInputText('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.focus();
    }
  };

  return (
    <div className="border-t border-[#1e1e2e] bg-[#0d0d14]/95 backdrop-blur-lg p-3 sm:p-4 z-20">
      <div className="max-w-3xl mx-auto space-y-2">
        {/* Speaking Status Banner (if TTS active) */}
        {isSpeaking && (
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-purple-950/50 border border-purple-700/50 text-xs text-purple-100 animate-fadeIn">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-purple-400 animate-pulse" />
              <span className="font-medium">SmartVoice is speaking aloud...</span>
            </div>
            <div className="flex items-center gap-1.5">
              {isSpeakingPaused ? (
                <button
                  type="button"
                  onClick={onResumeSpeaking}
                  title="Resume speech"
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 transition-colors"
                >
                  <Play className="w-3 h-3" />
                  <span>Resume</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onPauseSpeaking}
                  title="Pause speech"
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 transition-colors"
                >
                  <Pause className="w-3 h-3" />
                  <span>Pause</span>
                </button>
              )}
              <button
                type="button"
                onClick={onStopSpeaking}
                title="Stop AI voice (Esc)"
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold transition-colors"
              >
                <Square className="w-3 h-3" />
                <span>Stop Voice</span>
              </button>
            </div>
          </div>
        )}

        {/* Listening / Waveform Banner */}
        {isListening && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-red-950/30 border border-red-800/40 text-xs text-red-200 animate-fadeIn">
            <div className="flex items-center gap-3 min-w-0">
              <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
              </span>
              <span className="font-medium truncate">
                {sttMode === 'whisper' ? 'Listening (Whisper HD Mic)...' : 'Listening to your voice...'}
              </span>
              <WaveformVisualizer active={true} barCount={7} />
              {sttMode === 'whisper' && (
                <div className="hidden sm:flex items-center w-16 h-1.5 bg-red-950/70 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-purple-400 to-emerald-400 transition-all duration-75"
                    style={{ width: `${Math.max(8, Math.round(audioLevel * 100))}%` }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              {sttMode !== 'whisper' && onSwitchToHDAudio && (
                <button
                  type="button"
                  onClick={onSwitchToHDAudio}
                  title="Switch to local Whisper HD microphone recognition"
                  className="px-2 py-1 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 border border-purple-500/30 text-purple-200 text-[11px] font-medium transition-colors"
                >
                  Use HD Mic
                </button>
              )}
              <button
                type="button"
                onClick={onStopListening}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/25 hover:bg-red-500/40 text-red-200 font-medium text-xs transition-colors"
              >
                <Square className="w-3 h-3" />
                <span>Done</span>
              </button>
            </div>
          </div>
        )}

        {/* Interim Speech Preview */}
        {interimTranscript && (
          <div className="px-3 py-1.5 text-xs text-purple-300 italic bg-purple-950/20 border border-purple-800/20 rounded-lg truncate">
            &ldquo;{interimTranscript}&rdquo;
          </div>
        )}

        {/* Speech Error Banner (dismissible) */}
        {speechError && (
          <div className="px-3 py-1.5 text-xs text-rose-300 bg-rose-950/30 border border-rose-800/30 rounded-lg flex items-center justify-between gap-2 animate-fadeIn">
            <span>{speechError}</span>
            {onClearSpeechError && (
              <button
                type="button"
                onClick={onClearSpeechError}
                title="Dismiss"
                className="p-0.5 rounded hover:bg-white/10 text-rose-300/80 hover:text-white flex-shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Main Input Control Bar */}
        <div className="flex items-end gap-2 bg-[#161622] border border-[#242436] rounded-2xl p-2 shadow-inner focus-within:border-purple-500/60 transition-colors">
          {/* Microphone Toggle Button */}
          <button
            type="button"
            onClick={isListening ? onStopListening : onStartListening}
            disabled={!isSpeechSupported}
            title={
              !isSpeechSupported
                ? 'Speech recognition not supported in this browser'
                : isListening
                ? 'Stop listening'
                : 'Click to speak'
            }
            className={`p-2.5 rounded-xl transition-all duration-200 flex-shrink-0 ${
              isListening
                ? 'bg-red-600 text-white animate-pulse shadow-md shadow-red-600/30 scale-105'
                : 'text-zinc-400 hover:text-white hover:bg-white/5 active:scale-95'
            } ${!isSpeechSupported ? 'opacity-40 cursor-not-allowed' : ''}`}
          >
            {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {/* Web Search Toggle Pill */}
          <button
            type="button"
            onClick={() => setUseSearch(!useSearch)}
            title="Toggle Live Web Search"
            className={`p-2 rounded-xl transition-all duration-200 flex-shrink-0 flex items-center gap-1.5 text-xs ${
              useSearch
                ? 'bg-blue-600/30 text-blue-300 border border-blue-500/40 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span className="font-medium text-[11px] hidden sm:inline">{useSearch ? 'Search On' : 'Search'}</span>
          </button>

          {/* Text Input Area */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={inputText}
            onChange={(e) => {
              setInputText(e.target.value);
              if (speechError && onClearSpeechError) onClearSpeechError();
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              isListening
                ? 'Listening to speech...'
                : 'Ask SmartVoice anything, or click the mic to speak...'
            }
            className="flex-1 bg-transparent border-0 text-sm text-zinc-100 placeholder-zinc-500 resize-none py-2 px-1 focus:outline-hidden min-h-[36px] max-h-[120px] scrollbar-thin scrollbar-thumb-zinc-700"
          />

          {/* Clear text button */}
          {inputText && (
            <button
              type="button"
              onClick={handleClear}
              title="Clear input"
              className="p-2 text-zinc-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors flex-shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {/* Prominent Stop AI Voice button right inside dock when speaking */}
          {isSpeaking && onStopSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              title="Stop AI Voice (Esc)"
              className="px-3 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs flex items-center gap-1.5 shadow-md shadow-red-600/30 active:scale-95 transition-all flex-shrink-0"
            >
              <VolumeX className="w-4 h-4" />
              <span className="hidden sm:inline">Stop</span>
            </button>
          )}

          {/* Send Button */}
          <button
            type="button"
            onClick={handleSend}
            disabled={(!inputText.trim() && !interimTranscript.trim()) || isLoading}
            title="Send message"
            className="p-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 disabled:opacity-40 disabled:hover:from-purple-600 disabled:hover:to-blue-600 disabled:cursor-not-allowed text-white shadow-md shadow-purple-600/20 active:scale-95 transition-all flex-shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>

        {/* Footer shortcuts hint */}
        <div className="flex items-center justify-between px-1 text-[11px] text-zinc-500">
          <div className="flex items-center gap-2">
            <span>Press <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono text-[10px]">Enter</kbd> to send</span>
            <span>•</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono text-[10px]">Shift+Enter</kbd> for newline</span>
          </div>

          <div className="flex items-center gap-1">
            <span>Voice &amp; Text Assistant</span>
          </div>
        </div>
      </div>
    </div>
  );
}
