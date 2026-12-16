const API_BASE = '/api';

export const api = {
  // Chat
  async sendMessage(message, conversationId = null, useSearch = false) {
    const res = await fetch(`${API_BASE}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, conversation_id: conversationId, use_search: useSearch }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Server error' }));
      throw new Error(err.detail || err.error || 'Failed to send message');
    }
    return res.json();
  },

  // Conversations
  async getConversations() {
    const res = await fetch(`${API_BASE}/conversations`);
    if (!res.ok) throw new Error('Failed to load conversations');
    return res.json();
  },

  async getConversation(id) {
    const res = await fetch(`${API_BASE}/conversations/${id}`);
    if (!res.ok) throw new Error('Failed to load conversation');
    return res.json();
  },

  async deleteConversation(id) {
    const res = await fetch(`${API_BASE}/conversations/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to delete conversation');
    // 204 No Content — no JSON body to parse
    return null;
  },

  async renameConversation(id, title) {
    const res = await fetch(`${API_BASE}/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) throw new Error('Failed to rename conversation');
    return res.json();
  },

  async regenerateResponse(conversationId) {
    const res = await fetch(`${API_BASE}/conversations/${conversationId}/regenerate`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error('Failed to regenerate response');
    return res.json();
  },

  // Search & URL opening
  async search(query) {
    const res = await fetch(`${API_BASE}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) throw new Error('Search failed');
    return res.json();
  },

  async openUrl(url) {
    const res = await fetch(`${API_BASE}/open-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) throw new Error('Failed to open URL');
    return res.json();
  },

  // Speech-to-Text fallback transcription
  async transcribeAudio(wavBlob, language = 'en-US') {
    const formData = new FormData();
    formData.append('audio', wavBlob, 'speech.wav');
    formData.append('language', language);
    const res = await fetch(`${API_BASE}/transcribe`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Transcription failed' }));
      throw new Error(err.detail || 'Transcription failed');
    }
    return res.json();
  },

  async listenLocal(language = 'en-US', maxSeconds = 9.0) {
    const res = await fetch(`${API_BASE}/listen-local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language, max_seconds: maxSeconds }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Host microphone capture failed' }));
      throw new Error(err.detail || 'Host microphone capture failed');
    }
    return res.json();
  },

  async stopLocalListen() {
    await fetch(`${API_BASE}/listen-local/stop`, { method: 'POST' }).catch(() => null);
  },

  async synthesizeSpeech(text, { voice = null, rate = 1.0, signal = undefined } = {}) {
    const res = await fetch(`${API_BASE}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice, rate }),
      signal,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'TTS synthesis failed' }));
      throw new Error(err.detail || 'TTS synthesis failed');
    }
    return res.blob();
  },

  // Health & API Configuration
  async checkHealth() {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) throw new Error('Backend unavailable');
    return res.json();
  },

  async saveApiKey(provider, apiKey) {
    const res = await fetch(`${API_BASE}/settings/api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, api_key: apiKey }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Failed to save key' }));
      throw new Error(err.detail || 'Failed to save key');
    }
    return res.json();
  },
};
