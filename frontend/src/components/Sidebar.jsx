import { useState, useMemo } from 'react';
import {
  MessageSquare,
  Plus,
  Trash2,
  Edit2,
  Check,
  X,
  Settings as SettingsIcon,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  Activity,
  Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { formatDate } from '../utils/formatters.js';

export default function Sidebar() {
  const {
    conversations,
    currentConversation,
    sidebarOpen,
    toggleSidebar,
    newConversation,
    loadConversation,
    deleteConversation,
    renameConversation,
    theme,
    toggleTheme,
    toggleSettings,
    backendStatus,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [historyError, setHistoryError] = useState('');

  // Filter conversations based on search
  const filteredConversations = useMemo(() => {
    if (!searchQuery.trim()) return conversations;
    const q = searchQuery.toLowerCase();
    return conversations.filter((c) => (c.title || '').toLowerCase().includes(q));
  }, [conversations, searchQuery]);

  const handleStartEdit = (conv, e) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingId(conv.id);
    setEditTitle(conv.title || '');
  };

  const handleSaveEdit = async (id, e) => {
    e.stopPropagation();
    if (editTitle.trim()) {
      await renameConversation(id, editTitle.trim());
    }
    setEditingId(null);
  };

  const handleCancelEdit = (e) => {
    e.stopPropagation();
    setEditingId(null);
  };

  const handleRequestDelete = (id, e) => {
    e.stopPropagation();
    setEditingId(null);
    setHistoryError('');
    setConfirmDeleteId((prev) => (prev === id ? null : id));
  };

  const handleConfirmDelete = async (id, e) => {
    e.stopPropagation();
    setHistoryError('');
    const ok = await deleteConversation(id);
    if (!ok) {
      setHistoryError('Could not delete conversation. Please try again.');
    }
    setConfirmDeleteId(null);
  };

  const handleCancelDelete = (e) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
  };

  return (
    <>
      {/* Mobile Backdrop overlay */}
      {sidebarOpen && (
        <div
          onClick={toggleSidebar}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden"
        />
      )}

      {/* Main Sidebar container */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-50 flex flex-col h-full bg-[#111118] border-r border-[#1e1e2e] transition-all duration-300 ease-in-out ${
          sidebarOpen ? 'w-72 translate-x-0' : 'w-0 -translate-x-full md:w-0 md:translate-x-0'
        } overflow-hidden`}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between p-4 border-b border-[#1e1e2e]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-purple-600 via-indigo-600 to-blue-500 flex items-center justify-center shadow-lg shadow-purple-500/25">
              <span className="text-white font-bold text-base">S</span>
            </div>
            <div>
              <h1 className="font-bold text-sm tracking-tight text-white flex items-center gap-1.5">
                SmartVoice
                <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/30">
                  AI
                </span>
              </h1>
              <p className="text-[11px] text-zinc-400">Intelligent Assistant</p>
            </div>
          </div>

          <button
            onClick={toggleSidebar}
            title="Collapse sidebar"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        </div>

        {/* New Conversation Button */}
        <div className="p-3">
          <button
            type="button"
            onClick={newConversation}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-medium text-xs shadow-md shadow-purple-600/20 transition-all active:scale-[0.98]"
          >
            <Plus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>
        </div>

        {/* Search input if there are multiple conversations */}
        {conversations.length > 3 && (
          <div className="px-3 pb-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search history..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#16161f] border border-[#232334] rounded-lg text-zinc-200 placeholder-zinc-500 focus:outline-hidden focus:border-purple-500/50"
              />
            </div>
          </div>
        )}

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto px-2 py-1 space-y-1 scrollbar-thin scrollbar-thumb-zinc-800">
          <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
            <span>History</span>
            {conversations.length > 0 && (
              <span className="text-[10px] font-normal text-zinc-500">
                {conversations.length}
              </span>
            )}
          </div>

          {historyError && (
            <div className="mx-2 mb-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-300">
              {historyError}
            </div>
          )}

          {filteredConversations.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-zinc-500">
              {searchQuery ? 'No matching conversations' : 'No conversations yet'}
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isActive = currentConversation?.id === conv.id;
              const isEditing = editingId === conv.id;
              const isConfirmDelete = confirmDeleteId === conv.id;

              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    if (!isEditing && !isConfirmDelete) {
                      loadConversation(conv.id);
                    }
                  }}
                  className={`group relative flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer transition-all ${
                    isActive
                      ? 'bg-purple-600/20 text-white border border-purple-500/30'
                      : 'text-zinc-400 hover:bg-[#181824] hover:text-zinc-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <MessageSquare
                      className={`w-3.5 h-3.5 flex-shrink-0 ${
                        isActive ? 'text-purple-400' : 'text-zinc-500'
                      }`}
                    />

                    {isEditing ? (
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEdit(conv.id, e);
                          if (e.key === 'Escape') handleCancelEdit(e);
                        }}
                        autoFocus
                        onClick={(e) => e.stopPropagation()}
                        className="w-full bg-black/50 border border-purple-500 rounded px-1.5 py-0.5 text-xs text-white focus:outline-hidden"
                      />
                    ) : isConfirmDelete ? (
                      <span className="truncate text-rose-300 font-medium">
                        Delete this chat?
                      </span>
                    ) : (
                      <div className="truncate">
                        <span className="block truncate font-medium">
                          {conv.title || 'Conversation'}
                        </span>
                        <span className="text-[10px] text-zinc-500 block">
                          {conv.updated_at ? formatDate(conv.updated_at) : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Action buttons (always subtle, highlighted on active/hover/confirm) */}
                  <div
                    className={`flex items-center gap-1 transition-opacity ml-2 ${
                      isActive || isEditing || isConfirmDelete
                        ? 'opacity-100'
                        : 'opacity-65 group-hover:opacity-100'
                    }`}
                  >
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          onClick={(e) => handleSaveEdit(conv.id, e)}
                          title="Save"
                          className="p-1 rounded hover:bg-white/10 text-green-400"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          title="Cancel"
                          className="p-1 rounded hover:bg-white/10 text-red-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : isConfirmDelete ? (
                      <>
                        <button
                          type="button"
                          onClick={(e) => handleConfirmDelete(conv.id, e)}
                          title="Confirm delete"
                          aria-label="Confirm delete"
                          className="p-1 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-300"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelDelete}
                          title="Cancel delete"
                          aria-label="Cancel delete"
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={(e) => handleStartEdit(conv, e)}
                          title="Rename"
                          aria-label="Rename conversation"
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleRequestDelete(conv.id, e)}
                          title="Delete"
                          aria-label="Delete conversation"
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Footer Section */}
        <div className="p-3 border-t border-[#1e1e2e] space-y-2 bg-[#0d0d13]">
          {/* Status pill */}
          <div className="flex items-center justify-between px-2 py-1 text-[11px] text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  backendStatus === 'online'
                    ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50'
                    : backendStatus === 'checking'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-rose-500'
                }`}
              />
              <span className="capitalize">{backendStatus}</span>
            </span>
            <span className="text-[10px] text-zinc-500">v1.0.0</span>
          </div>

          <div className="flex items-center gap-1">
            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-[#16161f] hover:bg-[#20202e] border border-[#232334] text-xs text-zinc-300 transition-colors"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-purple-400" />
                  <span>Dark</span>
                </>
              )}
            </button>

            {/* Settings Trigger */}
            <button
              type="button"
              onClick={toggleSettings}
              title="Settings"
              className="flex items-center justify-center p-2 rounded-lg bg-[#16161f] hover:bg-[#20202e] border border-[#232334] text-zinc-300 transition-colors"
            >
              <SettingsIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
