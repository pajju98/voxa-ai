import { useEffect, useState, useRef, useCallback } from 'react';
import { AppProvider, useApp } from './context/AppContext.jsx';
import Sidebar from './components/Sidebar.jsx';
import ChatArea from './components/ChatArea.jsx';
import InputArea from './components/InputArea.jsx';
import Settings from './components/Settings.jsx';
import useSpeechRecognition from './hooks/useSpeechRecognition.js';
import useSpeechSynthesis from './hooks/useSpeechSynthesis.js';
import { cleanTextForSpeech } from './utils/formatters.js';

function MainLayout() {
  const {
    messages,
    isLoading,
    setAssistantState,
    sendMessage,
    addAssistantMessage,
    newConversation,
    setTheme,
    continuousVoiceMode,
    registerSpeechHandler,
  } = useApp();

  const [currentSpeakingText, setCurrentSpeakingText] = useState('');
  const spokenMessageIdsRef = useRef(new Set());
  const voiceModeActiveRef = useRef(false);
  const consecutiveEmptyCountRef = useRef(0);
  const isSubmittingSpeechRef = useRef(false);

  const continuousVoiceModeRef = useRef(continuousVoiceMode);
  useEffect(() => {
    continuousVoiceModeRef.current = continuousVoiceMode;
  }, [continuousVoiceMode]);

  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Voice Output Hook (Text-to-Speech)
  const {
    speak,
    stop: stopSpeaking,
    pause: pauseSpeaking,
    resume: resumeSpeaking,
    isSpeaking,
    isPaused: isSpeakingPaused,
    voices,
    selectedVoice,
    setSelectedVoice,
    rate: speechRate,
    setRate: setSpeechRate,
    autoSpeak,
    setAutoSpeak,
  } = useSpeechSynthesis();

  const startListeningRef = useRef(null);

  /**
   * Single Controlled Speech-Output Manager.
   * Ensures every response is spoken at most once and coordinates listen-after-speak cleanly.
   */
  const speakAssistantResponse = useCallback(
    (msg, options = {}) => {
      if (!msg) return;

      const msgId = msg.id || (typeof msg === 'string' ? msg : null);
      const content = typeof msg === 'string' ? msg : msg.content;
      if (!content || !content.trim()) return;

      if (msgId && spokenMessageIdsRef.current.has(msgId)) {
        return;
      }
      if (msgId) {
        spokenMessageIdsRef.current.add(msgId);
      }

      if (!options.isVoice && !autoSpeak && !options.forceSpeak) {
        return;
      }

      stopSpeaking();
      setCurrentSpeakingText(content);
      setAssistantState('speaking');

      const cleanSpeech = cleanTextForSpeech(content);

      speak(cleanSpeech, () => {
        setCurrentSpeakingText('');
        setAssistantState('idle');

        if ((options.isClarification || options.keepListening) && voiceModeActiveRef.current) {
          setTimeout(() => {
            if (startListeningRef.current && voiceModeActiveRef.current) {
              startListeningRef.current();
            }
          }, 350);
          return;
        }

        if (continuousVoiceModeRef.current && voiceModeActiveRef.current) {
          setTimeout(() => {
            if (startListeningRef.current && voiceModeActiveRef.current) {
              startListeningRef.current();
            }
          }, 400);
        } else {
          voiceModeActiveRef.current = false;
        }
      });
    },
    [autoSpeak, stopSpeaking, setAssistantState, speak]
  );

  useEffect(() => {
    registerSpeechHandler(speakAssistantResponse);
  }, [registerSpeechHandler, speakAssistantResponse]);

  // Voice command handler
  const handleSpeechFinal = useCallback(
    (text) => {
      const lower = text.toLowerCase().trim().replace(/[.!?]+$/, '');

      // 1. Speech interruption commands
      if (
        lower.includes('stop speaking') ||
        lower.includes('be quiet') ||
        lower.includes('stop talking') ||
        lower === 'silence' ||
        lower === 'shut up'
      ) {
        stopSpeaking();
        setCurrentSpeakingText('');
        setAssistantState('idle');
        return;
      }

      // 2. Wake-word / Siri-like greeting activation
      if (
        lower === 'hey smartvoice' ||
        lower === 'hi smartvoice' ||
        lower === 'hello smartvoice' ||
        lower === 'hey siri' ||
        lower === 'hey google' ||
        lower === 'ok google'
      ) {
        const greetText = "Yes, I'm listening. How can I help you?";
        const greetMsg = addAssistantMessage(greetText, { isClarification: true });
        speakAssistantResponse(greetMsg, {
          isVoice: true,
          keepListening: true,
          forceSpeak: true,
        });
        return;
      }

      // 3. Repeat last assistant answer
      if (
        lower === 'repeat' ||
        lower === 'repeat that' ||
        lower === 'repeat the answer' ||
        lower === 'say that again'
      ) {
        const lastAsst = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
        if (lastAsst) {
          stopSpeaking();
          setCurrentSpeakingText(lastAsst.content);
          setAssistantState('speaking');
          speak(cleanTextForSpeech(lastAsst.content), () => {
            setCurrentSpeakingText('');
            setAssistantState('idle');
          });
        } else {
          const msg = addAssistantMessage("There isn't a previous response to repeat yet.");
          speakAssistantResponse(msg, { isVoice: true, forceSpeak: true });
        }
        return;
      }

      // 4. Start new / clear conversation via voice
      if (
        lower === 'new conversation' ||
        lower === 'start a new conversation' ||
        lower === 'start new conversation' ||
        lower === 'new chat' ||
        lower === 'clear conversation'
      ) {
        stopSpeaking();
        newConversation();
        const freshMsg = addAssistantMessage("Started a fresh conversation. What would you like to talk about?");
        speakAssistantResponse(freshMsg, { isVoice: true, keepListening: true, forceSpeak: true });
        return;
      }

      // 5. Theme switching via voice
      if (lower.includes('light mode') || lower.includes('light theme')) {
        setTheme('light');
        const msg = addAssistantMessage('Switched to light mode.');
        speakAssistantResponse(msg, { isVoice: true, forceSpeak: true });
        return;
      }
      if (lower.includes('dark mode') || lower.includes('dark theme')) {
        setTheme('dark');
        const msg = addAssistantMessage('Switched to dark mode.');
        speakAssistantResponse(msg, { isVoice: true, forceSpeak: true });
        return;
      }

      // 6. Stop listening session
      if (
        lower === 'stop listening' ||
        lower === 'cancel' ||
        lower === 'goodbye' ||
        lower === 'bye'
      ) {
        stopSpeaking();
        voiceModeActiveRef.current = false;
        setAssistantState('idle');
        const bye = "I've stopped listening. Tap the microphone whenever you want to talk again.";
        const byeMsg = addAssistantMessage(bye, { isClarification: true });
        speakAssistantResponse(byeMsg, { isVoice: true, forceSpeak: true });
        return;
      }

      // 7. Forward recognized speech to backend
      if (isSubmittingSpeechRef.current) return;
      isSubmittingSpeechRef.current = true;
      consecutiveEmptyCountRef.current = 0;

      sendMessage(text, false, true).finally(() => {
        isSubmittingSpeechRef.current = false;
      });
    },
    [
      stopSpeaking,
      setAssistantState,
      addAssistantMessage,
      speakAssistantResponse,
      speak,
      newConversation,
      setTheme,
      sendMessage,
    ]
  );

  const handleSpeechEmpty = useCallback(() => {
    if (!voiceModeActiveRef.current) return;

    consecutiveEmptyCountRef.current += 1;

    if (consecutiveEmptyCountRef.current <= 2) {
      const clarifyText = "Sorry, I didn't catch that. Could you please repeat?";
      const clarifyMsg = addAssistantMessage(clarifyText, { isClarification: true });
      speakAssistantResponse(clarifyMsg, {
        isVoice: true,
        isClarification: true,
        forceSpeak: true,
      });
    } else {
      const waitText = "I'll wait until you're ready. Tap the microphone when you want to speak.";
      const waitMsg = addAssistantMessage(waitText, { isClarification: true });
      voiceModeActiveRef.current = false;
      consecutiveEmptyCountRef.current = 0;
      speakAssistantResponse(waitMsg, { isVoice: true, forceSpeak: true });
    }
  }, [addAssistantMessage, speakAssistantResponse]);

  const handleSpeechError = useCallback(
    (errorMessage, errorCode) => {
      voiceModeActiveRef.current = false;
      setAssistantState('idle');
      let msg = errorMessage || "I'm having trouble hearing you right now. You can also type your message below.";
      if (errorCode === 'not-allowed' || errorCode === 'audio-capture') {
        msg = "I'm having trouble accessing your microphone. Please check browser permissions or type your question below.";
      }
      const errMsg = addAssistantMessage(msg, { isError: true });
      speakAssistantResponse(errMsg, { isVoice: true, isError: true, forceSpeak: false });
    },
    [addAssistantMessage, speakAssistantResponse, setAssistantState]
  );

  // Voice Input Hook (Speech-to-Text)
  const {
    isListening,
    startListening,
    stopListening,
    switchToHDAudio,
    clearError: clearSpeechError,
    transcript: speechTranscript,
    interimTranscript,
    audioLevel,
    sttMode,
    error: speechError,
    isSupported: isSpeechSupported,
    resetTranscript,
  } = useSpeechRecognition({
    onSpeechFinal: handleSpeechFinal,
    onSpeechEmpty: handleSpeechEmpty,
    onError: handleSpeechError,
    onSpeechStart: () => {
      if (isSpeaking) {
        stopSpeaking();
      }
    },
  });

  // Global Escape key shortcut to immediately stop AI voice
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && isSpeaking) {
        stopSpeaking();
        setCurrentSpeakingText('');
        setAssistantState('idle');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSpeaking, stopSpeaking, setAssistantState]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Synchronise Assistant State with voice activity
  useEffect(() => {
    if (isLoading) {
      setAssistantState('processing');
    } else if (isSpeaking) {
      setAssistantState('speaking');
    } else if (isListening) {
      setAssistantState('listening');
    } else {
      setAssistantState('idle');
    }
  }, [isLoading, isSpeaking, isListening, setAssistantState]);

  useEffect(() => {
    if (!isSpeaking) {
      setCurrentSpeakingText('');
    }
  }, [isSpeaking]);

  const handleSpeakMessage = useCallback(
    (text) => {
      if (isSpeaking && currentSpeakingText === text) {
        stopSpeaking();
        setCurrentSpeakingText('');
        setAssistantState('idle');
      } else {
        stopSpeaking();
        setCurrentSpeakingText(text);
        setAssistantState('speaking');
        speak(cleanTextForSpeech(text), () => {
          setCurrentSpeakingText('');
          setAssistantState('idle');
        });
      }
    },
    [isSpeaking, currentSpeakingText, stopSpeaking, speak, setAssistantState]
  );

  const handleTestVoice = useCallback(() => {
    speak('Hello! I am SmartVoice, your intelligent conversational AI assistant.');
  }, [speak]);

  const handleStartListening = useCallback(() => {
    voiceModeActiveRef.current = true;
    consecutiveEmptyCountRef.current = 0;
    if (isSpeaking) {
      stopSpeaking();
    }
    clearSpeechError();
    resetTranscript();
    startListening();
  }, [isSpeaking, stopSpeaking, clearSpeechError, resetTranscript, startListening]);

  const handleStopListening = useCallback(() => {
    voiceModeActiveRef.current = false;
    stopListening();
  }, [stopListening]);

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[#0a0a0f] text-zinc-100 font-sans antialiased">
      <Sidebar />

      <main className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
        <ChatArea
          onSpeakMessage={handleSpeakMessage}
          currentSpeakingText={currentSpeakingText}
          isSpeaking={isSpeaking}
          autoSpeak={autoSpeak}
          onToggleAutoSpeak={() => {
            if (isSpeaking) stopSpeaking();
            setAutoSpeak(!autoSpeak);
          }}
          isListening={isListening}
          onStartListening={handleStartListening}
          onStopListening={handleStopListening}
          onStopSpeaking={stopSpeaking}
        />

        <InputArea
          isListening={isListening}
          onStartListening={handleStartListening}
          onStopListening={handleStopListening}
          onSwitchToHDAudio={switchToHDAudio}
          onClearSpeechError={clearSpeechError}
          speechTranscript={speechTranscript}
          interimTranscript={interimTranscript}
          audioLevel={audioLevel}
          sttMode={sttMode}
          speechError={speechError}
          isSpeechSupported={isSpeechSupported}
          isSpeaking={isSpeaking}
          isSpeakingPaused={isSpeakingPaused}
          onStopSpeaking={stopSpeaking}
          onPauseSpeaking={pauseSpeaking}
          onResumeSpeaking={resumeSpeaking}
        />
      </main>

      <Settings
        voices={voices}
        selectedVoice={selectedVoice}
        onSelectVoice={setSelectedVoice}
        speechRate={speechRate}
        onChangeSpeechRate={setSpeechRate}
        autoSpeak={autoSpeak}
        onToggleAutoSpeak={setAutoSpeak}
        onTestVoice={handleTestVoice}
      />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
}
