import { useState } from 'react';
import { X, Volume2, Mic, Palette, Server, Play, RotateCcw, Key } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api } from '../services/api.js';

export default function Settings({
  voices = [],
  selectedVoice = null,
  onSelectVoice,
  speechRate = 1,
  onChangeSpeechRate,
  autoSpeak = false,
  onToggleAutoSpeak,
  onTestVoice,
}) {
  const {
    settingsOpen,
    toggleSettings,
    theme,
    toggleTheme,
    backendStatus,
    aiInfo,
    checkBackend,
    continuousVoiceMode,
    setContinuousVoiceMode,
  } = useApp();

  const [keyProvider, setKeyProvider] = useState('gemini');
  const [newApiKey, setNewApiKey] = useState('');
  const [keySaveMsg, setKeySaveMsg] = useState(null);
  const [savingKey, setSavingKey] = useState(false);

  const handleSaveApiKey = async (e) => {
    e.preventDefault();
    if (!newApiKey.trim()) return;
    setSavingKey(true);
    setKeySaveMsg(null);
    try {
      const res = await api.saveApiKey(keyProvider, newApiKey.trim());
      setKeySaveMsg({ ok: res.verified, text: res.message });
      if (res.verified) setNewApiKey('');
      await checkBackend();
    } catch (err) {
      setKeySaveMsg({ ok: false, text: err.message || 'Failed to save API key.' });
    } finally {
      setSavingKey(false);
    }
  };

  if (!settingsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fadeIn">
      <div
        className="w-full max-w-md rounded-2xl bg-[#14141e] border border-[#26263a] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[#222234] bg-[#101018]">
          <h2 className="text-sm font-bold text-white tracking-wide flex items-center gap-2">
            <span>Settings &amp; Preferences</span>
          </h2>
          <button
            type="button"
            onClick={toggleSettings}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Settings Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs text-zinc-300 scrollbar-thin scrollbar-thumb-zinc-700">
          {/* Appearance Section */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-zinc-400 font-semibold uppercase tracking-wider text-[10px]">
              <Palette className="w-3.5 h-3.5 text-purple-400" />
              <span>Appearance</span>
            </div>
            <div className="p-3 rounded-xl bg-[#181826] border border-[#252538] flex items-center justify-between">
              <div>
                <div className="font-medium text-white">Theme Mode</div>
                <div className="text-[11px] text-zinc-400">
                  Currently using {theme} theme
                </div>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                className="px-3 py-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-300 font-medium transition-colors"
              >
                Switch to {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
            </div>
          </div>

          {/* Voice Output (SpeechSynthesis) Section */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-zinc-400 font-semibold uppercase tracking-wider text-[10px]">
              <Volume2 className="w-3.5 h-3.5 text-blue-400" />
              <span>Voice Output (Text-to-Speech)</span>
            </div>

            <div className="p-3 rounded-xl bg-[#181826] border border-[#252538] space-y-3">
              {/* Auto-Speak Toggle */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-white">Auto-speak Responses</div>
                  <div className="text-[11px] text-zinc-400">
                    Automatically speak aloud AI replies
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSpeak}
                    onChange={(e) => onToggleAutoSpeak(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-zinc-700 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600" />
                </label>
              </div>

              {/* Voice Selection Dropdown */}
              <div>
                <label className="block text-zinc-300 font-medium mb-1">
                  Assistant Voice
                </label>
                <select
                  value={selectedVoice?.name || ''}
                  onChange={(e) => {
                    const v = voices.find((item) => item.name === e.target.value);
                    if (v && onSelectVoice) onSelectVoice(v);
                  }}
                  className="w-full bg-[#12121c] border border-[#2a2a3e] rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-hidden focus:border-purple-500"
                >
                  {voices.length === 0 ? (
                    <option value="">Default System Voice</option>
                  ) : (
                    voices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Speech Speed Slider */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <span className="font-medium text-zinc-300">Speech Rate</span>
                  <span className="text-purple-400 font-mono text-[11px]">
                    {speechRate}x
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.1"
                  value={speechRate}
                  onChange={(e) => onChangeSpeechRate(parseFloat(e.target.value))}
                  className="w-full accent-purple-500 cursor-pointer"
                />
              </div>

              {/* Test Voice Button */}
              {onTestVoice && (
                <button
                  type="button"
                  onClick={onTestVoice}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#202032] hover:bg-[#28283e] border border-white/10 text-zinc-200 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 text-purple-400" />
                  <span>Test Current Voice</span>
                </button>
              )}
            </div>
          </div>

          {/* Voice Input (Speech Recognition) Section */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-zinc-400 font-semibold uppercase tracking-wider text-[10px]">
              <Mic className="w-3.5 h-3.5 text-emerald-400" />
              <span>Voice Input (Speech-to-Text)</span>
            </div>

            <div className="p-3 rounded-xl bg-[#181826] border border-[#252538] space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-white">Hybrid Speech Recognition</div>
                  <div className="text-[11px] text-zinc-400">
                    Web Speech API with automatic Audio STT fallback
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-medium">
                  Active
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Uses the browser native Web Speech API for low-latency voice-to-text.
              </p>

              {/* Continuous Conversation Mode Toggle */}
              <div className="flex items-center justify-between pt-2 border-t border-white/5">
                <div>
                  <div className="font-medium text-white">Continuous Conversation</div>
                  <div className="text-[11px] text-zinc-400">
                    Automatically listen for your next question after responding
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={continuousVoiceMode}
                    onChange={(e) => setContinuousVoiceMode(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-zinc-700 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600" />
                </label>
              </div>
            </div>
          </div>

          {/* Backend & AI Status Section */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-zinc-400 font-semibold uppercase tracking-wider text-[10px]">
              <Server className="w-3.5 h-3.5 text-amber-400" />
              <span>Backend &amp; AI Status</span>
            </div>

            <div className="p-3 rounded-xl bg-[#181826] border border-[#252538] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">FastAPI Server:</span>
                <span className="flex items-center gap-1.5 font-medium text-white">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      backendStatus === 'online' ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                  <span className="capitalize">{backendStatus}</span>
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-zinc-400">AI Model:</span>
                <span className="text-zinc-200 font-medium">
                  {aiInfo?.model || 'gemini-3.8-flash'}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-zinc-400">AI Engine Status:</span>
                <span
                  className={`text-xs font-medium ${
                    aiInfo?.status === 'ready' || aiInfo?.status === 'local_ready'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                >
                  {aiInfo?.status === 'ready'
                    ? 'Cloud Connected'
                    : aiInfo?.status === 'local_ready'
                    ? 'Local Neural AI Active'
                    : 'Live Web Fallback'}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Database:</span>
                <span className="text-zinc-200">SQLite (WAL mode)</span>
              </div>

              <button
                type="button"
                onClick={checkBackend}
                className="w-full mt-2 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#202032] hover:bg-[#28283e] border border-white/10 text-zinc-200 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                <span>Re-check Backend Connection</span>
              </button>

              {/* Secure Cloud AI Key Updater (stored strictly in backend/.env) */}
              <form onSubmit={handleSaveApiKey} className="pt-2.5 mt-2 border-t border-white/5 space-y-2">
                <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
                  <Key className="w-3.5 h-3.5 text-purple-400" />
                  <span>Connect Cloud AI Key (Backend .env)</span>
                </div>
                <div className="flex gap-1.5">
                  <select
                    value={keyProvider}
                    onChange={(e) => setKeyProvider(e.target.value)}
                    className="bg-[#12121c] border border-[#2a2a3e] rounded-lg px-2 py-1.5 text-xs text-zinc-200 focus:outline-hidden focus:border-purple-500"
                  >
                    <option value="gemini">Gemini</option>
                    <option value="groq">Groq</option>
                  </select>
                  <input
                    type="password"
                    value={newApiKey}
                    onChange={(e) => setNewApiKey(e.target.value)}
                    placeholder={keyProvider === 'gemini' ? 'Paste AIza... Gemini key' : 'Paste gsk_... Groq key'}
                    className="flex-1 bg-[#12121c] border border-[#2a2a3e] rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-hidden focus:border-purple-500"
                  />
                  <button
                    type="submit"
                    disabled={savingKey || !newApiKey.trim()}
                    className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-medium text-xs transition-colors"
                  >
                    {savingKey ? '...' : 'Save'}
                  </button>
                </div>
                {keySaveMsg && (
                  <p className={`text-[11px] ${keySaveMsg.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {keySaveMsg.text}
                  </p>
                )}
              </form>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-[#222234] bg-[#101018] flex justify-end">
          <button
            type="button"
            onClick={toggleSettings}
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-medium text-xs transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
