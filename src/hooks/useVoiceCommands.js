import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Hands-free controls for the camera workspace.
 * Listening starts automatically when the workspace opens (if supported by the browser).
 */
export function useVoiceCommands({
  onCapture,
  onModeChange,
  onStartCamera,
  onStopCamera,
  onStop,
  onStopTalking,
  onRepeat,
  onHelp,
  onOpenApp,
  onVoiceOutputChange,
  language = 'en',
  enabled = true
} = {}) {
  const [isListening, setIsListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const [supportChecked, setSupportChecked] = useState(false);
  const [lastCommand, setLastCommand] = useState('');
  const [recognitionError, setRecognitionError] = useState(null);

  const recognitionRef = useRef(null);
  const shouldListenRef = useRef(false);
  const manuallyStoppedRef = useRef(false);
  const enabledRef = useRef(enabled);
  const restartTimerRef = useRef(null);
  const callbacksRef = useRef({});

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  useEffect(() => {
    callbacksRef.current = {
      onCapture,
      onModeChange,
      onStartCamera,
      onStopCamera,
      onStop,
      onStopTalking,
      onRepeat,
      onHelp,
      onOpenApp,
      onVoiceOutputChange
    };
  });

  const startListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition || !supported) return false;

    manuallyStoppedRef.current = false;
    shouldListenRef.current = true;
    setRecognitionError(null);
    try {
      recognition.start();
      return true;
    } catch (error) {
      // Calling start while Chrome is already listening is harmless.
      if (error?.name !== 'InvalidStateError') {
        shouldListenRef.current = false;
        setRecognitionError(error?.name || 'unknown');
      }
      return false;
    }
  }, [supported]);

  const stopListening = useCallback((manual = false) => {
    if (manual) manuallyStoppedRef.current = true;
    shouldListenRef.current = false;
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      // The recognizer may already have stopped.
    }
    setIsListening(false);
  }, []);

  const toggleListening = useCallback(() => {
    if (isListening) stopListening(true);
    else startListening();
  }, [isListening, startListening, stopListening]);

  useEffect(() => {
    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition) {
      setSupported(false);
      setSupportChecked(true);
      return undefined;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.lang = ({ en: 'en-US', hi: 'hi-IN', bn: 'bn-IN' })[language] || 'en-US';

    recognition.onstart = () => {
      setIsListening(true);
      setRecognitionError(null);
    };

    recognition.onend = () => {
      setIsListening(false);
      if (!shouldListenRef.current || !enabledRef.current) return;

      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        if (!shouldListenRef.current || !enabledRef.current) return;
        try {
          recognition.start();
        } catch (error) {
          if (error?.name !== 'InvalidStateError') {
            shouldListenRef.current = false;
            setRecognitionError(error?.name || 'unknown');
          }
        }
      }, 300);
    };

    recognition.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setRecognitionError(event.error);
      }
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(event.error)) {
        shouldListenRef.current = false;
        setIsListening(false);
      }
    };

    recognition.onresult = (event) => {
      const lastIndex = event.results.length - 1;
      const transcript = event.results[lastIndex]?.[0]?.transcript?.trim().toLowerCase() || '';
      if (!transcript) return;
      setLastCommand(transcript);

      const has = (...phrases) => phrases.some((phrase) => transcript.includes(phrase));
      const callbacks = callbacksRef.current;

      // Do not let EchoSight's own spoken narration trigger a second command.
      const speechIsPlaying = typeof window !== 'undefined' &&
        (window.speechSynthesis?.speaking || window._echosight_tts_active);
      const safeCameraCommand = has(
        'start camera', 'start the camera', 'open camera', 'open the camera',
        'turn on camera', 'turn the camera on', 'enable camera', 'camera on',
        'stop camera', 'stop the camera', 'close camera', 'close the camera',
        'turn off camera', 'turn the camera off'
      );
      const openWorkspaceCommand = has(
        'open app', 'open the app', 'open the application', 'open up', 'open echosight', 'open echo sight',
        'start app', 'start the app', 'launch app', 'launch echosight', 'go to app', 'go to the app',
        'take me to the app', 'begin app', 'open workspace', 'go to workspace',
        'open the workspace', 'open camera workspace'
      ) || transcript === 'open';
      if (
        speechIsPlaying &&
        !safeCameraCommand &&
        !openWorkspaceCommand &&
        !has('stop talking', 'quiet', 'pause speech', 'stop speaking')
      ) return;

      if (has('stop camera', 'stop the camera', 'close camera', 'close the camera', 'turn off camera', 'turn the camera off', 'switch off camera', 'कैमरा बंद', 'ক্যামেরা বন্ধ')) {
        callbacks.onStopCamera?.();
        return;
      }

      if (has('start camera', 'start the camera', 'open camera', 'open the camera', 'turn on camera', 'turn the camera on', 'enable camera', 'camera on', 'कैमरा चालू', 'ক্যামেরা চালু')) {
        if (callbacks.onStartCamera) callbacks.onStartCamera();
        else callbacks.onOpenApp?.({ startCamera: true });
        return;
      }

      if (
        callbacks.onOpenApp &&
        (has('open echosight', 'open echo sight', 'start echosight', 'start echo sight', 'open app', 'open the app', 'open the application', 'open up', 'start app', 'start the app', 'launch app', 'launch echosight', 'go to app', 'go to the app', 'take me to the app', 'begin app', 'open workspace', 'go to workspace', 'open the workspace', 'open camera workspace') || transcript === 'open')
      ) {
        callbacks.onOpenApp({ startCamera: false });
        return;
      }

      if (has('voice off', 'mute voice', 'turn off speech', 'disable voice output', 'voice output off')) {
        callbacks.onVoiceOutputChange?.(false);
        return;
      }

      if (has('voice on', 'turn on voice', 'enable voice', 'enable voice output', 'voice output on')) {
        callbacks.onVoiceOutputChange?.(true);
        return;
      }

      if (has('voice status', 'voice help', 'what can i say', 'help')) {
        callbacks.onHelp?.();
        return;
      }

      if (has('currency', 'money', 'rupee', 'पैसा', 'টাকা')) {
        callbacks.onModeChange?.('currency');
        return;
      }

      if (has('medicine', 'pill', 'tablet', 'दवा', 'ঔষধ')) {
        callbacks.onModeChange?.('medicine');
        return;
      }

      if (has('food', 'snack', 'खाना', 'খাবার')) {
        callbacks.onModeChange?.('food');
        return;
      }

      if (has('text', 'read', 'sign', 'पढ़ो', 'পড়ো')) {
        callbacks.onModeChange?.('text');
        return;
      }

      if (has('general', 'surroundings', 'scene', 'describe')) {
        callbacks.onModeChange?.('general');
        return;
      }

      if (has('capture', 'take photo', 'take a photo', 'click', 'scan', 'photo', 'picture', 'खींचो', 'फोटो', 'ছবি')) {
        callbacks.onCapture?.();
        return;
      }

      if (has('stop talking', 'quiet', 'pause speech', 'stop speaking', 'रुको', 'থামো')) {
        callbacks.onStopTalking?.();
        return;
      }

      if (has('repeat', 'again', 'फिर से', 'আবার')) {
        callbacks.onRepeat?.();
        return;
      }

      if (transcript === 'stop') {
        callbacks.onStop?.();
        callbacks.onStopCamera?.();
      }
    };

    recognitionRef.current = recognition;
    setSupported(true);
    setSupportChecked(true);

    return () => {
      shouldListenRef.current = false;
      if (restartTimerRef.current) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      try {
        recognition.abort();
      } catch {
        // Ignore cleanup errors.
      }
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
  }, [language]);

  useEffect(() => {
    if (!supportChecked || !supported) return;
    if (enabled && !manuallyStoppedRef.current) startListening();
    else if (!enabled) stopListening();
  }, [enabled, language, supportChecked, supported, startListening, stopListening]);

  return {
    isListening,
    supported,
    supportChecked,
    lastCommand,
    recognitionError,
    startListening,
    stopListening,
    toggleListening
  };
}

export default useVoiceCommands;
