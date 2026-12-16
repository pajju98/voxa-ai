import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../services/api.js';

const STATES = {
  IDLE: 'idle',
  LISTENING: 'listening',
  ERROR: 'error',
};

/**
 * Downsample Float32 PCM from sourceSampleRate to targetSampleRate (16kHz)
 * and encode as a 16-bit mono PCM WAV Blob.
 */
function encodeWavBlob(chunks, sourceSampleRate, targetSampleRate = 16000) {
  let totalLength = 0;
  for (const chunk of chunks) totalLength += chunk.length;

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  let samples = merged;
  let sampleRate = sourceSampleRate;

  if (sourceSampleRate > targetSampleRate) {
    const ratio = sourceSampleRate / targetSampleRate;
    const newLength = Math.floor(merged.length / ratio);
    const downsampled = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(Math.floor((i + 1) * ratio), merged.length);
      let sum = 0;
      for (let j = start; j < end; j++) sum += merged[j];
      downsampled[i] = sum / Math.max(1, end - start);
    }
    samples = downsampled;
    sampleRate = targetSampleRate;
  }

  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (pos, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let idx = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    idx += 2;
  }

  return new Blob([view], { type: 'audio/wav' });
}

/**
 * Hybrid Speech Recognition hook:
 *  - Attempts native Web Speech API when available.
 *  - Automatically falls back (or switches directly) to Web Audio API PCM capture
 *    + adaptive noise-floor VAD + local Whisper backend STT (/api/transcribe).
 *  - Exposes live audioLevel (0..1) and switchToHDAudio() for instant manual fallback.
 */
export default function useSpeechRecognition({
  onSpeechFinal,
  onSpeechEmpty,
  onError,
  onSpeechStart,
} = {}) {
  const [state, setState] = useState(STATES.IDLE);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [sttMode, setSttMode] = useState('auto'); // 'browser' | 'whisper' | 'auto'

  const recognitionRef = useRef(null);
  const hasDetectedSpeechRef = useRef(false);
  const finalUtteranceRef = useRef('');
  const latestInterimRef = useRef('');
  const hasSubmittedUtteranceRef = useRef(false);
  const manualStopRef = useRef(false);
  const silenceTimeoutRef = useRef(null);
  const hasReportedEmptyRef = useRef(false);

  // Audio-Capture / Whisper STT refs
  const useAudioFallbackRef = useRef(false);
  const useHostMicRef = useRef(false);
  const isHostListeningRef = useRef(false);
  const isAudioRecordingRef = useRef(false);
  const mediaStreamRef = useRef(null);
  const audioContextRef = useRef(null);
  const processorRef = useRef(null);
  const gainNodeRef = useRef(null);
  const pcmChunksRef = useRef([]);
  const vadIntervalRef = useRef(null);
  const captureStartTimeRef = useRef(0);
  const lastVoiceTimeRef = useRef(0);
  const noiseFloorRef = useRef(0.001);
  const maxPeakRef = useRef(0);

  const onSpeechFinalRef = useRef(onSpeechFinal);
  const onSpeechEmptyRef = useRef(onSpeechEmpty);
  const onErrorRef = useRef(onError);
  const onSpeechStartRef = useRef(onSpeechStart);

  useEffect(() => {
    onSpeechFinalRef.current = onSpeechFinal;
    onSpeechEmptyRef.current = onSpeechEmpty;
    onErrorRef.current = onError;
    onSpeechStartRef.current = onSpeechStart;
  }, [onSpeechFinal, onSpeechEmpty, onError, onSpeechStart]);

  const isWebSpeechSupported =
    typeof window !== 'undefined' &&
    !!(window.SpeechRecognition || window.webkitSpeechRecognition);

  const isAudioSupported =
    typeof navigator !== 'undefined' &&
    !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  const isSupported = isWebSpeechSupported || isAudioSupported;

  const getErrorMessage = useCallback((errorCode) => {
    const errorMessages = {
      'not-allowed': 'Microphone permission was denied. Please allow microphone access in your browser.',
      'no-speech': "Sorry, I didn't catch that. Could you please repeat?",
      network: 'Switching to local Whisper HD microphone recognition...',
      aborted: 'Speech recognition was stopped.',
      'audio-capture': 'No microphone detected. Please connect a microphone or type below.',
      'service-not-allowed': 'Switching to local Whisper HD microphone recognition...',
    };
    return errorMessages[errorCode] || `Microphone error (${errorCode}). Please try again or type below.`;
  }, []);

  const submitSpeech = useCallback((text) => {
    const trimmed = (text || '').trim();
    if (!trimmed || hasSubmittedUtteranceRef.current) return;

    hasSubmittedUtteranceRef.current = true;
    latestInterimRef.current = '';
    setTranscript(trimmed);
    setInterimTranscript('');

    if (onSpeechFinalRef.current) {
      onSpeechFinalRef.current(trimmed);
    }
  }, []);

  const cleanupAudioResources = useCallback(() => {
    if (vadIntervalRef.current) {
      clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        /* ignore */
      }
      processorRef.current = null;
    }
    if (gainNodeRef.current) {
      try {
        gainNodeRef.current.disconnect();
      } catch {
        /* ignore */
      }
      gainNodeRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch {
        /* ignore */
      }
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      } catch {
        /* ignore */
      }
      mediaStreamRef.current = null;
    }
    isAudioRecordingRef.current = false;
    setAudioLevel(0);
  }, []);

  const finalizeAudioCapture = useCallback(
    async (forceCancel = false) => {
      if (!isAudioRecordingRef.current) return;

      const chunks = pcmChunksRef.current;
      const sampleRate = audioContextRef.current?.sampleRate || 48000;
      const elapsedMs = Date.now() - captureStartTimeRef.current;

      pcmChunksRef.current = [];
      cleanupAudioResources();
      setState(STATES.IDLE);

      // Only cancel if explicitly requested AND recording was extremely brief (< 350ms)
      if (forceCancel || chunks.length === 0 || elapsedMs < 350) {
        setInterimTranscript('');
        if (!forceCancel && !hasReportedEmptyRef.current) {
          hasReportedEmptyRef.current = true;
          if (onSpeechEmptyRef.current) onSpeechEmptyRef.current();
        }
        return;
      }

      try {
        setInterimTranscript('Transcribing speech...');
        const wavBlob = encodeWavBlob(chunks, sampleRate, 16000);
        const result = await api.transcribeAudio(wavBlob, 'en-US');
        setInterimTranscript('');

        if (result?.text && result.text.trim()) {
          submitSpeech(result.text);
        } else if (result?.status === 'mic_muted') {
          const msg =
            "Your Windows microphone is muted. Please press your laptop's Mic Mute key (Fn+F4) or unmute it in Windows Sound Settings, then click the microphone again.";
          setError(msg);
          setState(STATES.ERROR);
          if (onErrorRef.current) onErrorRef.current(msg, 'mic-muted');
        } else if (!hasReportedEmptyRef.current) {
          hasReportedEmptyRef.current = true;
          if (onSpeechEmptyRef.current) onSpeechEmptyRef.current();
        }
      } catch (err) {
        setInterimTranscript('');
        const msg = err?.message || 'Unable to transcribe audio. Please try again.';
        setError(msg);
        setState(STATES.ERROR);
        if (onErrorRef.current) onErrorRef.current(msg, 'transcribe-failed');
      }
    },
    [cleanupAudioResources, submitSpeech]
  );

  const startHostMicCapture = useCallback(async () => {
    if (isHostListeningRef.current) return;
    cleanupAudioResources();
    isHostListeningRef.current = true;
    useHostMicRef.current = true;
    setError(null);
    setSttMode('host-mic');
    setState(STATES.LISTENING);
    setInterimTranscript('Listening via PC Microphone... speak clearly');
    hasSubmittedUtteranceRef.current = false;
    hasReportedEmptyRef.current = false;
    manualStopRef.current = false;

    if (onSpeechStartRef.current) {
      onSpeechStartRef.current();
    }

    // Subtle visual bar pulse while host VAD listens
    let pulseTick = 0;
    const pulseTimer = setInterval(() => {
      pulseTick += 1;
      setAudioLevel(0.18 + 0.14 * Math.abs(Math.sin(pulseTick * 0.45)));
    }, 120);

    try {
      const result = await api.listenLocal('en-US', 9.0);
      clearInterval(pulseTimer);
      isHostListeningRef.current = false;
      setAudioLevel(0);
      setState(STATES.IDLE);
      setInterimTranscript('');

      if (result?.text && result.text.trim()) {
        submitSpeech(result.text);
      } else if (result?.status === 'mic_muted') {
        useHostMicRef.current = false;
        const msg =
          "Your Windows microphone is muted. Please press your laptop's Mic Mute key (Fn+F4) or unmute it in Windows Sound Settings, then click the microphone again.";
        setError(msg);
        setState(STATES.ERROR);
        if (onErrorRef.current) onErrorRef.current(msg, 'mic-muted');
      } else if (!manualStopRef.current && !hasReportedEmptyRef.current && result?.status !== 'busy') {
        hasReportedEmptyRef.current = true;
        if (onSpeechEmptyRef.current) onSpeechEmptyRef.current();
      }
    } catch (err) {
      clearInterval(pulseTimer);
      isHostListeningRef.current = false;
      setAudioLevel(0);
      setInterimTranscript('');
      const msg = err?.message || 'Host microphone could not capture audio.';
      setError(msg);
      setState(STATES.ERROR);
      if (onErrorRef.current) onErrorRef.current(msg, 'audio-capture');
    }
  }, [cleanupAudioResources, submitSpeech]);

  // Start Web Audio API Microphone Recording + Adaptive VAD
  const startAudioCapture = useCallback(async () => {
    if (useHostMicRef.current) {
      startHostMicCapture();
      return;
    }

    if (!isAudioSupported) {
      startHostMicCapture();
      return;
    }

    cleanupAudioResources();
    setError(null);
    setSttMode('whisper');
    setInterimTranscript('Listening (HD Voice)... speak now');
    hasDetectedSpeechRef.current = false;
    hasSubmittedUtteranceRef.current = false;
    hasReportedEmptyRef.current = false;
    manualStopRef.current = false;
    pcmChunksRef.current = [];
    noiseFloorRef.current = 0.0005;
    maxPeakRef.current = 0;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      audioContextRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const zeroGain = ctx.createGain();
      zeroGain.gain.value = 0;

      let frameCount = 0;
      processor.onaudioprocess = (event) => {
        if (!isAudioRecordingRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
        frameCount += 1;

        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < input.length; i++) {
          const val = input[i];
          const abs = val < 0 ? -val : val;
          if (abs > peak) peak = abs;
          sumSq += val * val;
        }
        if (peak > maxPeakRef.current) maxPeakRef.current = peak;

        const rms = Math.sqrt(sumSq / input.length);
        setAudioLevel(Math.min(1, rms * 24));

        // Detect virtual/webview muted mic (pure digital zeros after ~1s) -> switch to PC Host Mic!
        if (frameCount >= 12 && maxPeakRef.current < 1e-6) {
          console.warn('Browser microphone stream is producing digital silence; switching to Windows host mic...');
          cleanupAudioResources();
          startHostMicCapture();
          return;
        }

        // Calibrate baseline noise over first ~3 frames, then trigger dynamically
        if (frameCount <= 3) {
          noiseFloorRef.current = Math.max(0.0004, Math.min(0.01, rms * 1.4));
        }
        const threshold = Math.max(0.0012, noiseFloorRef.current * 2.2);

        if (rms > threshold) {
          if (!hasDetectedSpeechRef.current) {
            hasDetectedSpeechRef.current = true;
            setInterimTranscript('Hearing your voice… pause 1s when finished');
          }
          lastVoiceTimeRef.current = Date.now();
        }
      };

      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(ctx.destination);

      processorRef.current = processor;
      gainNodeRef.current = zeroGain;
      isAudioRecordingRef.current = true;
      captureStartTimeRef.current = Date.now();
      lastVoiceTimeRef.current = Date.now();
      setState(STATES.LISTENING);

      if (onSpeechStartRef.current) {
        onSpeechStartRef.current();
      }

      vadIntervalRef.current = setInterval(() => {
        if (!isAudioRecordingRef.current) return;
        const now = Date.now();
        const elapsed = now - captureStartTimeRef.current;
        const silenceSinceVoice = now - lastVoiceTimeRef.current;

        if (hasDetectedSpeechRef.current && silenceSinceVoice >= 1050) {
          finalizeAudioCapture(false);
        } else if (!hasDetectedSpeechRef.current && elapsed >= 6000) {
          finalizeAudioCapture(false);
        } else if (elapsed >= 15000) {
          finalizeAudioCapture(false);
        }
      }, 200);
    } catch {
      // If browser getUserMedia fails or is blocked, seamlessly try PC Host Mic!
      cleanupAudioResources();
      startHostMicCapture();
    }
  }, [isAudioSupported, cleanupAudioResources, finalizeAudioCapture, startHostMicCapture]);

  const createRecognition = useCallback(() => {
    if (!isWebSpeechSupported) return null;

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();

    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setState(STATES.LISTENING);
      setSttMode('browser');
      setError(null);
      hasDetectedSpeechRef.current = false;
      finalUtteranceRef.current = '';
      latestInterimRef.current = '';
      hasSubmittedUtteranceRef.current = false;
      hasReportedEmptyRef.current = false;
      manualStopRef.current = false;

      if (onSpeechStartRef.current) {
        onSpeechStartRef.current();
      }
    };

    recognition.onresult = (event) => {
      hasDetectedSpeechRef.current = true;
      let finalPiece = '';
      let interimPiece = '';

      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finalPiece += res[0].transcript;
        } else {
          interimPiece += res[0].transcript;
        }
      }

      if (finalPiece.trim()) {
        finalUtteranceRef.current = finalPiece;
        latestInterimRef.current = '';
        setInterimTranscript('');
        if (silenceTimeoutRef.current) clearTimeout(silenceTimeoutRef.current);
        submitSpeech(finalPiece);
      } else if (interimPiece.trim()) {
        latestInterimRef.current = interimPiece;
        setInterimTranscript(interimPiece);

        if (silenceTimeoutRef.current) clearTimeout(silenceTimeoutRef.current);
        if (interimPiece.trim().length >= 2) {
          silenceTimeoutRef.current = setTimeout(() => {
            if (!hasSubmittedUtteranceRef.current && latestInterimRef.current.trim()) {
              submitSpeech(latestInterimRef.current);
              if (recognitionRef.current) {
                try {
                  recognitionRef.current.stop();
                } catch {
                  /* ignore */
                }
              }
            }
          }, 1500);
        }
      }
    };

    recognition.onend = () => {
      if (useAudioFallbackRef.current && isAudioRecordingRef.current) {
        return;
      }

      setState(STATES.IDLE);
      setInterimTranscript('');
      if (silenceTimeoutRef.current) clearTimeout(silenceTimeoutRef.current);

      if (manualStopRef.current) return;

      const buffered = (finalUtteranceRef.current || latestInterimRef.current).trim();
      if (buffered && !hasSubmittedUtteranceRef.current) {
        submitSpeech(buffered);
        return;
      }

      if (!hasDetectedSpeechRef.current && !hasSubmittedUtteranceRef.current && !hasReportedEmptyRef.current) {
        hasReportedEmptyRef.current = true;
        if (onSpeechEmptyRef.current) {
          onSpeechEmptyRef.current();
        }
      }
    };

    recognition.onerror = (event) => {
      if (silenceTimeoutRef.current) clearTimeout(silenceTimeoutRef.current);

      // Seamless automatic switch to local Whisper HD audio capture on network/blocked errors
      if ((event.error === 'network' || event.error === 'service-not-allowed') && isAudioSupported) {
        useAudioFallbackRef.current = true;
        manualStopRef.current = true;
        try {
          recognition.abort();
        } catch {
          /* ignore */
        }
        startAudioCapture();
        return;
      }

      if (event.error === 'no-speech') {
        // If browser speech didn't pick up audio cleanly, also allow HD Whisper mode if user clicks again
        setState(STATES.IDLE);
        if (!manualStopRef.current && !hasSubmittedUtteranceRef.current && !hasReportedEmptyRef.current) {
          hasReportedEmptyRef.current = true;
          if (onSpeechEmptyRef.current) {
            onSpeechEmptyRef.current();
          }
        }
        return;
      }

      if (event.error === 'aborted') {
        setState(STATES.IDLE);
        return;
      }

      const message = getErrorMessage(event.error);
      setError(message);
      setState(STATES.ERROR);
      setInterimTranscript('');

      if (onErrorRef.current) {
        onErrorRef.current(message, event.error);
      }
    };

    return recognition;
  }, [isWebSpeechSupported, isAudioSupported, getErrorMessage, submitSpeech, startAudioCapture]);

  const startListening = useCallback(() => {
    if (!isSupported) {
      const msg = 'Voice input requires microphone access. Please type your message below.';
      setError(msg);
      setState(STATES.ERROR);
      if (onErrorRef.current) onErrorRef.current(msg, 'not-supported');
      return;
    }

    if (!isWebSpeechSupported || useAudioFallbackRef.current) {
      startAudioCapture();
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        /* ignore */
      }
    }

    const recognition = createRecognition();
    if (!recognition) {
      startAudioCapture();
      return;
    }

    recognitionRef.current = recognition;
    setError(null);
    setInterimTranscript('');
    manualStopRef.current = false;
    hasSubmittedUtteranceRef.current = false;
    latestInterimRef.current = '';

    try {
      recognition.start();
    } catch (err) {
      console.warn('Web Speech start failed, switching to HD audio capture:', err);
      useAudioFallbackRef.current = true;
      startAudioCapture();
    }
  }, [isSupported, isWebSpeechSupported, createRecognition, startAudioCapture]);

  // Let user force Whisper HD Mic Mode immediately with 1 click if browser STT isn't hearing them
  const switchToHDAudio = useCallback(() => {
    useAudioFallbackRef.current = true;
    manualStopRef.current = true;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        /* ignore */
      }
    }
    startAudioCapture();
  }, [startAudioCapture]);

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    if (silenceTimeoutRef.current) clearTimeout(silenceTimeoutRef.current);

    if (isHostListeningRef.current) {
      api.stopLocalListen();
      setInterimTranscript('Processing captured speech...');
      return;
    }

    if (isAudioRecordingRef.current) {
      // Always transcribe if user recorded audio instead of discarding quiet speech!
      finalizeAudioCapture(false);
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    setState(STATES.IDLE);
    setInterimTranscript('');
  }, [finalizeAudioCapture]);

  const clearError = useCallback(() => {
    setError(null);
    setState((prev) => (prev === STATES.ERROR ? STATES.IDLE : prev));
  }, []);

  const resetTranscript = useCallback(() => {
    setTranscript('');
    setInterimTranscript('');
    setError(null);
    hasSubmittedUtteranceRef.current = false;
    finalUtteranceRef.current = '';
    latestInterimRef.current = '';
  }, []);

  useEffect(() => {
    return () => {
      if (silenceTimeoutRef.current) clearTimeout(silenceTimeoutRef.current);
      cleanupAudioResources();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          /* ignore */
        }
        recognitionRef.current = null;
      }
    };
  }, [cleanupAudioResources]);

  return {
    state,
    transcript,
    interimTranscript,
    audioLevel,
    sttMode,
    isListening: state === STATES.LISTENING,
    error,
    isSupported,
    startListening,
    stopListening,
    switchToHDAudio,
    clearError,
    resetTranscript,
  };
}
