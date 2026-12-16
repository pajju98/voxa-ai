import { createContext, useContext, useReducer, useCallback, useEffect, useRef } from 'react';
import { api } from '../services/api.js';

const AppContext = createContext(null);

const ACTIONS = {
  SET_CONVERSATIONS: 'SET_CONVERSATIONS',
  SET_CURRENT_CONVERSATION: 'SET_CURRENT_CONVERSATION',
  SET_MESSAGES: 'SET_MESSAGES',
  ADD_MESSAGE: 'ADD_MESSAGE',
  REPLACE_LAST_ASSISTANT: 'REPLACE_LAST_ASSISTANT',
  SET_LOADING: 'SET_LOADING',
  SET_THEME: 'SET_THEME',
  SET_ASSISTANT_STATE: 'SET_ASSISTANT_STATE',
  SET_SIDEBAR_OPEN: 'SET_SIDEBAR_OPEN',
  SET_BACKEND_STATUS: 'SET_BACKEND_STATUS',
  SET_AI_INFO: 'SET_AI_INFO',
  SET_SETTINGS_OPEN: 'SET_SETTINGS_OPEN',
  REMOVE_CONVERSATION: 'REMOVE_CONVERSATION',
  UPDATE_CONVERSATION_TITLE: 'UPDATE_CONVERSATION_TITLE',
  SET_CONTINUOUS_VOICE: 'SET_CONTINUOUS_VOICE',
};

const initialState = {
  conversations: [],
  currentConversation: null,
  messages: [],
  isLoading: false,
  theme: localStorage.getItem('smartvoice-theme') || 'dark',
  assistantState: 'idle', // idle | listening | processing | speaking | error
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  backendStatus: 'checking', // checking | online | offline
  aiInfo: { configured: false, model: 'gemini-3.8-flash', status: 'checking' },
  settingsOpen: false,
  continuousVoiceMode: localStorage.getItem('smartvoice-continuous') === 'true',
};

function reducer(state, action) {
  switch (action.type) {
    case ACTIONS.SET_CONTINUOUS_VOICE:
      return { ...state, continuousVoiceMode: action.payload };
    case ACTIONS.SET_CONVERSATIONS:
      return { ...state, conversations: action.payload };
    case ACTIONS.SET_CURRENT_CONVERSATION:
      return { ...state, currentConversation: action.payload };
    case ACTIONS.SET_MESSAGES:
      return { ...state, messages: action.payload };
    case ACTIONS.ADD_MESSAGE:
      return { ...state, messages: [...state.messages, action.payload] };
    case ACTIONS.REPLACE_LAST_ASSISTANT: {
      const msgs = [...state.messages];
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].role === 'assistant') {
          msgs[i] = action.payload;
          break;
        }
      }
      return { ...state, messages: msgs };
    }
    case ACTIONS.SET_LOADING:
      return { ...state, isLoading: action.payload };
    case ACTIONS.SET_THEME:
      return { ...state, theme: action.payload };
    case ACTIONS.SET_ASSISTANT_STATE:
      return { ...state, assistantState: action.payload };
    case ACTIONS.SET_SIDEBAR_OPEN:
      return { ...state, sidebarOpen: action.payload };
    case ACTIONS.SET_BACKEND_STATUS:
      return { ...state, backendStatus: action.payload };
    case ACTIONS.SET_AI_INFO:
      return { ...state, aiInfo: action.payload };
    case ACTIONS.SET_SETTINGS_OPEN:
      return { ...state, settingsOpen: action.payload };
    case ACTIONS.REMOVE_CONVERSATION:
      return {
        ...state,
        conversations: state.conversations.filter((c) => c.id !== action.payload),
        currentConversation:
          state.currentConversation?.id === action.payload ? null : state.currentConversation,
        messages: state.currentConversation?.id === action.payload ? [] : state.messages,
      };
    case ACTIONS.UPDATE_CONVERSATION_TITLE:
      return {
        ...state,
        conversations: state.conversations.map((c) =>
          c.id === action.payload.id ? { ...c, title: action.payload.title } : c
        ),
        currentConversation:
          state.currentConversation?.id === action.payload.id
            ? { ...state.currentConversation, title: action.payload.title }
            : state.currentConversation,
      };
    default:
      return state;
  }
}

export function AppProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const speechHandlerRef = useRef(null);
  const currentConvIdRef = useRef(null);

  useEffect(() => {
    currentConvIdRef.current = state.currentConversation?.id || null;
  }, [state.currentConversation]);

  const registerSpeechHandler = useCallback((fn) => {
    speechHandlerRef.current = fn;
  }, []);

  // Apply theme class to documentElement whenever theme changes
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }
    localStorage.setItem('smartvoice-theme', state.theme);
  }, [state.theme]);

  // Check backend health & AI readiness
  const checkBackend = useCallback(async () => {
    dispatch({ type: ACTIONS.SET_BACKEND_STATUS, payload: 'checking' });
    try {
      const health = await api.checkHealth();
      dispatch({ type: ACTIONS.SET_BACKEND_STATUS, payload: 'online' });
      dispatch({
        type: ACTIONS.SET_AI_INFO,
        payload: {
          configured: Boolean(health.ai_configured),
          model: health.model || 'gemini-3.8-flash',
          status: health.ai_status || 'ready',
        },
      });
    } catch {
      dispatch({ type: ACTIONS.SET_BACKEND_STATUS, payload: 'offline' });
    }
  }, []);

  useEffect(() => {
    checkBackend();
  }, [checkBackend]);

  // Load conversation list and restore active conversation on refresh
  const loadConversations = useCallback(async (autoSelectSaved = true) => {
    try {
      const data = await api.getConversations();
      const list = data.conversations || data || [];
      dispatch({ type: ACTIONS.SET_CONVERSATIONS, payload: list });

      if (autoSelectSaved) {
        const savedId = localStorage.getItem('smartvoice-current-conv');
        if (savedId) {
          const exists = list.some((c) => c.id === savedId);
          if (exists) {
            const fullConv = await api.getConversation(savedId);
            currentConvIdRef.current = fullConv.id;
            dispatch({ type: ACTIONS.SET_CURRENT_CONVERSATION, payload: fullConv });
            dispatch({ type: ACTIONS.SET_MESSAGES, payload: fullConv.messages || [] });
          } else {
            localStorage.removeItem('smartvoice-current-conv');
          }
        }
      }
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }, []);

  useEffect(() => {
    if (state.backendStatus === 'online') {
      loadConversations(true);
    }
  }, [state.backendStatus, loadConversations]);

  const loadConversation = useCallback(async (id) => {
    try {
      const data = await api.getConversation(id);
      currentConvIdRef.current = id;
      localStorage.setItem('smartvoice-current-conv', id);
      dispatch({ type: ACTIONS.SET_CURRENT_CONVERSATION, payload: data });
      dispatch({ type: ACTIONS.SET_MESSAGES, payload: data.messages || [] });
      if (window.innerWidth < 768) {
        dispatch({ type: ACTIONS.SET_SIDEBAR_OPEN, payload: false });
      }
    } catch (err) {
      console.error('Failed to load conversation:', err);
    }
  }, []);

  const newConversation = useCallback(() => {
    currentConvIdRef.current = null;
    localStorage.removeItem('smartvoice-current-conv');
    dispatch({ type: ACTIONS.SET_CURRENT_CONVERSATION, payload: null });
    dispatch({ type: ACTIONS.SET_MESSAGES, payload: [] });
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      dispatch({ type: ACTIONS.SET_SIDEBAR_OPEN, payload: false });
    }
  }, []);

  const addAssistantMessage = useCallback((text, metadata = {}) => {
    const msg = {
      id: metadata.id || `asst_note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      content: text,
      created_at: new Date().toISOString(),
      metadata,
    };
    dispatch({ type: ACTIONS.ADD_MESSAGE, payload: msg });
    return msg;
  }, []);

  const sendMessage = useCallback(
    async (text, useSearch = false, isVoice = false) => {
      if (!text.trim()) return null;

      const userMsg = {
        id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: text,
        created_at: new Date().toISOString(),
        metadata: { isVoice },
      };
      dispatch({ type: ACTIONS.ADD_MESSAGE, payload: userMsg });
      dispatch({ type: ACTIONS.SET_LOADING, payload: true });
      dispatch({ type: ACTIONS.SET_ASSISTANT_STATE, payload: 'processing' });

      try {
        const data = await api.sendMessage(text, currentConvIdRef.current, useSearch);
        const assistantMsg = {
          id: data.message_id
            ? String(data.message_id)
            : `asst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: data.response || data.message || '',
          created_at: new Date().toISOString(),
          metadata: {
            sources: data.sources || [],
            model: data.model || '',
            action: data.action || null,
            isVoice,
          },
        };
        dispatch({ type: ACTIONS.ADD_MESSAGE, payload: assistantMsg });

        // Launch open_url action automatically; if popup-blocked/webview, open via local browser API
        if (data.action?.type === 'open_url' && data.action?.url) {
          let openedWindow = null;
          try {
            openedWindow = window.open(data.action.url, '_blank', 'noopener,noreferrer');
          } catch (e) {
            openedWindow = null;
          }
          if (!openedWindow || openedWindow.closed || typeof openedWindow.closed === 'undefined') {
            api.openUrl(data.action.url).catch(() => null);
          }
        }

        // Handle client-side countdown timer action
        if (data.action?.type === 'set_timer' && data.action?.seconds) {
          const delayMs = data.action.seconds * 1000;
          const timerLabel = data.action.label || `${data.action.seconds} seconds`;
          setTimeout(() => {
            const doneMsg = {
              id: `timer_${Date.now()}`,
              role: 'assistant',
              content: `Your ${timerLabel} timer is complete!`,
              created_at: new Date().toISOString(),
              metadata: { isTimerAlert: true },
            };
            dispatch({ type: ACTIONS.ADD_MESSAGE, payload: doneMsg });
            if (speechHandlerRef.current) {
              speechHandlerRef.current(doneMsg, { isVoice: true, forceSpeak: true });
            }
          }, delayMs);
        }

        if (data.conversation_id) {
          currentConvIdRef.current = data.conversation_id;
          localStorage.setItem('smartvoice-current-conv', data.conversation_id);
          const convData = {
            id: data.conversation_id,
            title: data.title || text.slice(0, 40),
          };
          dispatch({ type: ACTIONS.SET_CURRENT_CONVERSATION, payload: convData });
          loadConversations(false);
        }

        dispatch({ type: ACTIONS.SET_LOADING, payload: false });
        dispatch({ type: ACTIONS.SET_BACKEND_STATUS, payload: 'online' });

        if (speechHandlerRef.current) {
          speechHandlerRef.current(assistantMsg, { isVoice });
        }

        return assistantMsg;
      } catch (err) {
        const errorMsg = {
          id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: "I'm unable to connect to the SmartVoice server right now. Please make sure the backend is running and try again.",
          created_at: new Date().toISOString(),
          metadata: { isError: true, rawError: err.message, isVoice },
        };
        dispatch({ type: ACTIONS.ADD_MESSAGE, payload: errorMsg });
        dispatch({ type: ACTIONS.SET_LOADING, payload: false });
        dispatch({ type: ACTIONS.SET_ASSISTANT_STATE, payload: 'idle' });

        if (speechHandlerRef.current) {
          speechHandlerRef.current(errorMsg, { isVoice, isError: true, forceSpeak: isVoice });
        }

        return errorMsg;
      }
    },
    [loadConversations]
  );

  const deleteConversation = useCallback(async (id) => {
    try {
      await api.deleteConversation(id);
      if (currentConvIdRef.current === id) {
        currentConvIdRef.current = null;
        localStorage.removeItem('smartvoice-current-conv');
      }
      dispatch({ type: ACTIONS.REMOVE_CONVERSATION, payload: id });
      return true;
    } catch (err) {
      console.error('Failed to delete conversation:', err);
      return false;
    }
  }, []);

  const renameConversation = useCallback(async (id, title) => {
    try {
      await api.renameConversation(id, title);
      dispatch({ type: ACTIONS.UPDATE_CONVERSATION_TITLE, payload: { id, title } });
    } catch (err) {
      console.error('Failed to rename conversation:', err);
    }
  }, []);

  const regenerateResponse = useCallback(async () => {
    if (!currentConvIdRef.current) return null;

    dispatch({ type: ACTIONS.SET_LOADING, payload: true });
    dispatch({ type: ACTIONS.SET_ASSISTANT_STATE, payload: 'processing' });

    try {
      const data = await api.regenerateResponse(currentConvIdRef.current);
      const assistantMsg = {
        id: data.message_id
          ? String(data.message_id)
          : `asst_regen_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        content: data.response || data.message || '',
        created_at: new Date().toISOString(),
        metadata: {
          sources: data.sources || [],
          model: data.model || '',
        },
      };
      dispatch({ type: ACTIONS.REPLACE_LAST_ASSISTANT, payload: assistantMsg });
      dispatch({ type: ACTIONS.SET_ASSISTANT_STATE, payload: 'idle' });

      if (speechHandlerRef.current) {
        speechHandlerRef.current(assistantMsg, { isVoice: false, forceSpeak: false });
      }

      return assistantMsg;
    } catch (err) {
      console.error('Failed to regenerate:', err);
      dispatch({ type: ACTIONS.SET_ASSISTANT_STATE, payload: 'idle' });
      return null;
    } finally {
      dispatch({ type: ACTIONS.SET_LOADING, payload: false });
    }
  }, []);

  const toggleTheme = useCallback(() => {
    dispatch({
      type: ACTIONS.SET_THEME,
      payload: state.theme === 'dark' ? 'light' : 'dark',
    });
  }, [state.theme]);

  const setTheme = useCallback((mode) => {
    dispatch({ type: ACTIONS.SET_THEME, payload: mode });
  }, []);

  const toggleSidebar = useCallback(() => {
    dispatch({ type: ACTIONS.SET_SIDEBAR_OPEN, payload: !state.sidebarOpen });
  }, [state.sidebarOpen]);

  const setAssistantState = useCallback((s) => {
    dispatch({ type: ACTIONS.SET_ASSISTANT_STATE, payload: s });
  }, []);

  const toggleSettings = useCallback(() => {
    dispatch({ type: ACTIONS.SET_SETTINGS_OPEN, payload: !state.settingsOpen });
  }, [state.settingsOpen]);

  const setContinuousVoiceMode = useCallback((enabled) => {
    localStorage.setItem('smartvoice-continuous', enabled ? 'true' : 'false');
    dispatch({ type: ACTIONS.SET_CONTINUOUS_VOICE, payload: enabled });
  }, []);

  const value = {
    ...state,
    sendMessage,
    addAssistantMessage,
    loadConversations,
    loadConversation,
    newConversation,
    deleteConversation,
    renameConversation,
    regenerateResponse,
    toggleTheme,
    setTheme,
    toggleSidebar,
    setAssistantState,
    checkBackend,
    toggleSettings,
    setContinuousVoiceMode,
    registerSpeechHandler,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
}

export default AppContext;
