import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../services/api.js';

const NEURAL_VOICES = [
  { name: 'en-US-AriaNeural', lang: 'en-US (HD Neural)', isNeural: true },
  { name: 'en-US-JennyNeural', lang: 'en-US (HD Neural)', isNeural: true },
  { name: 'en-US-GuyNeural', lang: 'en-US (HD Neural)', isNeural: true },
  { name: 'en-IN-NeerjaNeural', lang: 'en-IN (HD Neural)', isNeural: true },
  { name: 'en-IN-PrabhatNeural', lang: 'en-IN (HD Neural)', isNeural: true },
  { name: 'en-GB-SoniaNeural', lang: 'en-GB (HD Neural)', isNeural: true },
];

/**
 * Split text into sentence-sized chunks for browser SpeechSynthesis fallback.
 */
function splitIntoSentences(text) {
  if (!text) return [];
  const sentences = text.match(/[^.!?]+[.!?]*(\s|$)/g);
  if (!sentences) return [text];
  const merged = [];
  let buffer = '';
  for (const s of sentences) {
    buffer += s;
    if (buffer.length >= 90) {
      merged.push(buffer.trim());
      buffer = '';
    }
  }
  if (buffer.trim()) merged.push(buffer.trim());
  return merged.length > 0 ? merged : [text];
}

/**
 * Unified Speech Synthesis hook:
 *  1. Primary: Server Neural TTS (/api/tts -> Edge-TTS MP3 or Windows SAPI WAV) via HTML5 Audio.
 *     Reliable across ALL browsers & IDE webviews, with instant Pause/Resume/Stop control.
 *  2. Fallback: Browser Web SpeechSynthesis API if backend audio fails.
 */
export default function useSpeechSynthesis({ onEnd } = {}) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [voices, setVoices] = useState(NEURAL_VOICES);
  const [selectedVoice, setSelectedVoice] = useState(NEURAL_VOICES[0]);
  const [rate, setRate] = useState(1);
  const [autoSpeak, setAutoSpeak] = useState(true);

  const audioRef = useRef(null);
  const objectUrlRef = useRef(null);
  const abortControllerRef = useRef(null);
  const sessionIdRef = useRef(0);

  // Browser fallback refs
  const utterancesRef = useRef([]);
  const currentIndexRef = useRef(0);
  const activeUtteranceRef = useRef(null);
  const selectedVoiceRef = useRef(selectedVoice);
  const isCancelledRef = useRef(false);
  const onEndRef = useRef(onEnd);
  const perSpeakCallbackRef = useRef(null);
  const keepAliveRef = useRef(null);

  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  useEffect(() => {
    selectedVoiceRef.current = selectedVoice;
  }, [selectedVoice]);

  const stopKeepAlive = useCallback(() => {
    if (keepAliveRef.current) {
      clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
  }, []);

  const startKeepAlive = useCallback(() => {
    stopKeepAlive();
    keepAliveRef.current = setInterval(() => {
      if (
        typeof window !== 'undefined' &&
        window.speechSynthesis &&
        window.speechSynthesis.speaking &&
        !window.speechSynthesis.paused
      ) {
        window.speechSynthesis.pause();
        window.speechSynthesis.resume();
      }
    }, 5000);
  }, [stopKeepAlive]);

  const cleanupAudioElement = useCallback(() => {
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {
        /* ignore */
      }
      abortControllerRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.src = '';
      } catch {
        /* ignore */
      }
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      try {
        URL.revokeObjectURL(objectUrlRef.current);
      } catch {
        /* ignore */
      }
      objectUrlRef.current = null;
    }
  }, []);

  // Merge curated HD neural voices with available browser voices
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;

    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices() || [];
      if (available.length > 0) {
        const filtered = available.filter((v) => v.lang && v.lang.startsWith('en'));
        setVoices([...NEURAL_VOICES, ...filtered]);
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  const finishPlayback = useCallback((session) => {
    if (session !== sessionIdRef.current || isCancelledRef.current) return;
    cleanupAudioElement();
    stopKeepAlive();
    activeUtteranceRef.current = null;
    setIsSpeaking(false);
    setIsPaused(false);
    const cb = perSpeakCallbackRef.current || onEndRef.current;
    perSpeakCallbackRef.current = null;
    if (cb) {
      cb();
    }
  }, [cleanupAudioElement, stopKeepAlive]);

  const speakNextBrowserChunk = useCallback((session) => {
    if (session !== sessionIdRef.current || isCancelledRef.current) {
      stopKeepAlive();
      activeUtteranceRef.current = null;
      return;
    }

    if (currentIndexRef.current >= utterancesRef.current.length) {
      finishPlayback(session);
      return;
    }

    const text = utterancesRef.current[currentIndexRef.current];
    if (!text || !text.trim()) {
      currentIndexRef.current += 1;
      speakNextBrowserChunk(session);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    const chosen = selectedVoiceRef.current;
    if (chosen && !chosen.isNeural && chosen.voiceURI) {
      utterance.voice = chosen;
    }
    utterance.rate = rate;
    utterance.pitch = 1;
    activeUtteranceRef.current = utterance;

    utterance.onend = () => {
      if (session !== sessionIdRef.current || isCancelledRef.current) return;
      currentIndexRef.current += 1;
      speakNextBrowserChunk(session);
    };

    utterance.onerror = () => {
      if (session !== sessionIdRef.current) return;
      activeUtteranceRef.current = null;
      stopKeepAlive();
      setIsSpeaking(false);
      setIsPaused(false);
    };

    window.speechSynthesis.speak(utterance);
  }, [rate, stopKeepAlive, finishPlayback]);

  const fallbackToBrowserSpeech = useCallback(
    (text, session) => {
      if (session !== sessionIdRef.current || isCancelledRef.current) return;
      if (typeof window === 'undefined' || !window.speechSynthesis) {
        finishPlayback(session);
        return;
      }
      try {
        window.speechSynthesis.cancel();
        utterancesRef.current = splitIntoSentences(text);
        currentIndexRef.current = 0;
        startKeepAlive();
        speakNextBrowserChunk(session);
      } catch {
        finishPlayback(session);
      }
    },
    [finishPlayback, startKeepAlive, speakNextBrowserChunk]
  );

  const stop = useCallback(() => {
    sessionIdRef.current += 1;
    isCancelledRef.current = true;
    perSpeakCallbackRef.current = null;
    activeUtteranceRef.current = null;
    cleanupAudioElement();
    stopKeepAlive();

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.pause();
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    utterancesRef.current = [];
    currentIndexRef.current = 0;
    setIsSpeaking(false);
    setIsPaused(false);
  }, [cleanupAudioElement, stopKeepAlive]);

  const speak = useCallback(
    async (text, onComplete = null) => {
      const trimmed = (text || '').trim();
      if (!trimmed) {
        if (onComplete) onComplete();
        return;
      }

      // Immediately cancel any active speech or in-flight TTS request
      stop();
      const mySession = (sessionIdRef.current += 1);
      isCancelledRef.current = false;
      perSpeakCallbackRef.current = onComplete;

      setIsSpeaking(true);
      setIsPaused(false);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const audioBlob = await api.synthesizeSpeech(trimmed, {
          voice: selectedVoiceRef.current?.name || null,
          rate,
          signal: controller.signal,
        });

        if (mySession !== sessionIdRef.current || isCancelledRef.current) return;
        if (!audioBlob || audioBlob.size < 128) {
          throw new Error('Empty TTS audio blob');
        }

        const url = URL.createObjectURL(audioBlob);
        objectUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        audio.onended = () => finishPlayback(mySession);
        audio.onerror = () => {
          cleanupAudioElement();
          fallbackToBrowserSpeech(trimmed, mySession);
        };

        await audio.play();
      } catch (err) {
        if (err?.name === 'AbortError' || mySession !== sessionIdRef.current || isCancelledRef.current) {
          return;
        }
        cleanupAudioElement();
        fallbackToBrowserSpeech(trimmed, mySession);
      }
    },
    [stop, rate, finishPlayback, cleanupAudioElement, fallbackToBrowserSpeech]
  );

  const pause = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPaused(true);
      return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      stopKeepAlive();
      window.speechSynthesis.pause();
      setIsPaused(true);
    }
  }, [stopKeepAlive]);

  const resume = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.play().catch(() => null);
      setIsPaused(false);
      return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.resume();
      startKeepAlive();
      setIsPaused(false);
    }
  }, [startKeepAlive]);

  useEffect(() => {
    return () => {
      sessionIdRef.current += 1;
      cleanupAudioElement();
      if (keepAliveRef.current) clearInterval(keepAliveRef.current);
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, [cleanupAudioElement]);

  return {
    speak,
    stop,
    pause,
    resume,
    isSpeaking,
    isPaused,
    voices,
    selectedVoice,
    setSelectedVoice,
    rate,
    setRate,
    autoSpeak,
    setAutoSpeak,
  };
}
