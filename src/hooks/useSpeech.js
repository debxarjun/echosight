import { useState, useEffect, useRef, useCallback } from 'react';
import { useSettings } from '../contexts/SettingsContext';

const LANG_MAP = {
  en: 'en-IN',
  hi: 'hi-IN',
  bn: 'bn-IN'
};

/**
 * Custom hook for Text-to-Speech using the Web Speech Synthesis API.
 */
export function useSpeech() {
  const { voiceEnabled, voiceSpeed, language: defaultLang } = useSettings();

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [supported, setSupported] = useState(false);

  const lastTextRef = useRef('');
  const lastLangRef = useRef(defaultLang);
  const utteranceRef = useRef(null);
  const echoGuardTimerRef = useRef(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      setSupported(true);
    }
  }, []);

  const stop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      window._echosight_tts_active = false;
      if (echoGuardTimerRef.current) window.clearTimeout(echoGuardTimerRef.current);
      echoGuardTimerRef.current = null;
    }
    setIsSpeaking(false);
    setIsPaused(false);
    utteranceRef.current = null;
  }, []);

  const pause = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      setIsPaused(true);
    }
  }, []);

  const resume = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
    }
  }, []);

  const speak = useCallback(
    (text, lang, remember = true) => {
      if (!text || !voiceEnabled) {
        return;
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        console.warn('Speech synthesis is not supported on this browser/platform.');
        return;
      }

      // Keep microphone recognition from reacting to EchoSight's own spoken output.
      window.speechSynthesis.cancel();
      window._echosight_tts_active = true;
      if (echoGuardTimerRef.current) window.clearTimeout(echoGuardTimerRef.current);
      echoGuardTimerRef.current = null;

      const selectedLang = lang || defaultLang;
      const bcpCode = LANG_MAP[selectedLang] || LANG_MAP[defaultLang] || 'en-IN';

      if (remember) {
        lastTextRef.current = text;
        lastLangRef.current = selectedLang;
      }

      // Clean up markdown formatting for natural voice output
      const cleanText = text
        .replace(/[*#_~`>]/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = bcpCode;
      utterance.rate = voiceSpeed || 1;
      utterance.pitch = 1;

      // Retain utterance on window to prevent browser from abruptly stopping long speech
      if (typeof window !== 'undefined') {
        window._echosight_active_utterance = utterance;
      }

      // Try selecting a matching voice if available
      const voices = window.speechSynthesis.getVoices();
      const matchedVoice = voices.find((v) => v.lang === bcpCode || v.lang.startsWith(bcpCode.slice(0, 2)));
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }

      const releaseEchoGuard = () => {
        if (echoGuardTimerRef.current) window.clearTimeout(echoGuardTimerRef.current);
        echoGuardTimerRef.current = window.setTimeout(() => {
          window._echosight_tts_active = false;
          echoGuardTimerRef.current = null;
        }, 1000);
      };

      utterance.onstart = () => {
        window._echosight_tts_active = true;
        setIsSpeaking(true);
        setIsPaused(false);
      };

      utterance.onend = () => {
        if (utteranceRef.current !== utterance) return;
        setIsSpeaking(false);
        setIsPaused(false);
        utteranceRef.current = null;
        releaseEchoGuard();
      };

      utterance.onerror = (event) => {
        if (utteranceRef.current !== utterance) return;
        // 'canceled' or 'interrupted' errors are normal when cancel() is invoked
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
          console.warn('Speech synthesis error:', event.error);
        }
        setIsSpeaking(false);
        setIsPaused(false);
        utteranceRef.current = null;
        releaseEchoGuard();
      };

      utterance.onpause = () => {
        setIsPaused(true);
      };

      utterance.onresume = () => {
        setIsPaused(false);
      };

      utteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
    },
    [voiceEnabled, voiceSpeed, defaultLang]
  );

  const speakAnnouncement = useCallback((text) => {
    speak(text, defaultLang, false);
  }, [speak, defaultLang]);

  const repeat = useCallback(() => {
    if (lastTextRef.current) {
      speak(lastTextRef.current, lastLangRef.current);
    }
  }, [speak]);

  // Clean up synthesis on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        window._echosight_tts_active = false;
        if (echoGuardTimerRef.current) window.clearTimeout(echoGuardTimerRef.current);
      }
    };
  }, []);

  return {
    isSpeaking,
    isPaused,
    supported,
    speak,
    speakAnnouncement,
    pause,
    resume,
    stop,
    repeat
  };
}

export default useSpeech;
