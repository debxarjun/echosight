import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  Video,
  VideoOff,
  RefreshCw,
  Upload,
  AlertTriangle,
  Loader2,
  Sparkles,
  Mic,
  MicOff
} from 'lucide-react';
import { useCamera } from '../hooks/useCamera';
import { useSettings } from '../contexts/SettingsContext';
import { useVoiceCommands } from '../hooks/useVoiceCommands';

const MODE_LABELS = {
  general: 'Scene Description',
  currency: 'Currency Detection',
  medicine: 'Medicine Reader',
  food: 'Food Scanner',
  text: 'Text Reader'
};

export default function CameraView({
  mode = 'general',
  onImageCaptured,
  isAnalyzing: externalIsAnalyzing,
  analysisStatus = '',
  lastCapturedImage,
  onModeChange,
  autoStartCamera = false,
  localPreparationStatus = '',
  onAutoStartHandled,
  onSpeakAnnouncement,
  onStopSpeech,
  onRepeatSpeech
}) {
  const { apiKey, language, voiceEnabled, setVoiceEnabled } = useSettings();
  const fileInputRef = useRef(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [capturedPreview, setCapturedPreview] = useState(null);
  const lastAnnouncedAnalysisStatusRef = useRef('');

  const {
    isActive,
    error: cameraError,
    videoRef,
    canvasRef,
    startCamera,
    stopCamera,
    switchCamera,
    captureImage
  } = useCamera('environment');

  const isAnalyzing = Boolean(externalIsAnalyzing);
  const modeTitle = MODE_LABELS[mode] || 'Scene Description';

  const announce = useCallback((message, { speak = true } = {}) => {
    setLiveAnnouncement(message);
    if (speak) onSpeakAnnouncement?.(message);
  }, [onSpeakAnnouncement]);

  useEffect(() => {
    if (!isAnalyzing) {
      lastAnnouncedAnalysisStatusRef.current = '';
      return;
    }
    if (!analysisStatus || lastAnnouncedAnalysisStatusRef.current === analysisStatus) return;
    lastAnnouncedAnalysisStatusRef.current = analysisStatus;
    announce(analysisStatus);
  }, [analysisStatus, announce, isAnalyzing]);

  const handleStartCamera = async () => {
    if (isActive) {
      announce('The camera is already on.');
      return true;
    }

    announce('Requesting camera access.');
    const stream = await startCamera();
    if (stream) {
      announce('Camera is ready.');
      return true;
    }

    announce('Camera did not start. Please allow camera access in your browser and try again.');
    return false;
  };

  const handleStopCamera = () => {
    stopCamera();
    announce(isActive ? 'Camera stopped and closed.' : 'The camera is already off.');
  };

  const handleToggleCamera = async () => {
    if (isActive) handleStopCamera();
    else await handleStartCamera();
  };

  const waitForVideoFrame = async () => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0) return;
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    throw new Error('The camera did not provide a video frame in time.');
  };

  const handleSwitchCamera = async () => {
    announce('Switching camera.');
    const stream = await switchCamera();
    announce(stream ? 'Camera switched.' : 'Could not switch camera.');
  };

  const handleCapture = async () => {
    if (isAnalyzing) {
      announce('An image is already being analyzed. Please wait.');
      return;
    }

    try {
      if (!isActive) {
        const started = await handleStartCamera();
        if (!started) return;
      }

      announce('Preparing the camera image.');
      await waitForVideoFrame();
      announce('Capturing now.');
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      const dataUrl = captureImage();
      setCapturedPreview(dataUrl);
      announce('Image captured. Analysis is starting.');
      if (onImageCaptured) onImageCaptured(dataUrl);
    } catch (err) {
      console.error('Capture error:', err);
      announce('I could not capture the image. Please try again.');
    }
  };

  const {
    isListening,
    supported: voiceSupported,
    supportChecked: voiceSupportChecked,
    lastCommand,
    recognitionError,
    toggleListening
  } = useVoiceCommands({
    onCapture: handleCapture,
    onStartCamera: handleStartCamera,
    onStopCamera: handleStopCamera,
    onStop: () => onStopSpeech?.(),
    onStopTalking: () => onStopSpeech?.(),
    onRepeat: onRepeatSpeech,
    onVoiceOutputChange: (enabled) => {
      if (enabled) {
        announce('Voice output is on.', { speak: false });
        setVoiceEnabled(true);
      } else {
        announce('Voice output is off.', { speak: false });
        onSpeakAnnouncement?.('Voice output is turning off.');
        setVoiceEnabled(false);
      }
    },
    onHelp: () => announce('The camera workspace supports hands-free camera controls, image capture, reader modes, and spoken output. The Help page lists the exact voice commands.'),
    onModeChange: (newMode) => {
      onModeChange?.(newMode);
      announce((MODE_LABELS[newMode] || 'Reader mode') + ' is ready.');
    },
    language
  });

  const autoCameraStartedRef = useRef(false);
  useEffect(() => {
    if (!autoStartCamera || autoCameraStartedRef.current) return;
    autoCameraStartedRef.current = true;
    (async () => {
      await handleStartCamera();
      onAutoStartHandled?.();
    })();
  }, [autoStartCamera, handleStartCamera, onAutoStartHandled]);

  const previousVoiceOutputRef = useRef(voiceEnabled);
  useEffect(() => {
    if (previousVoiceOutputRef.current === voiceEnabled) return;
    previousVoiceOutputRef.current = voiceEnabled;
    if (voiceEnabled) onSpeakAnnouncement?.('Voice output is on.');
  }, [voiceEnabled, onSpeakAnnouncement]);

  const voiceReadyAnnouncedRef = useRef(false);
  useEffect(() => {
    if (isListening && !voiceReadyAnnouncedRef.current) {
      voiceReadyAnnouncedRef.current = true;
      announce('Voice controls are ready. Say help for commands.');
    }
  }, [isListening, announce]);

  useEffect(() => {
    if (!voiceSupportChecked || voiceSupported || voiceReadyAnnouncedRef.current) return;
    voiceReadyAnnouncedRef.current = true;
    announce('Voice commands are not supported by this browser. Use your screen reader and keyboard controls.');
  }, [voiceSupportChecked, voiceSupported, announce]);

  useEffect(() => {
    if (!recognitionError) return;
    if (recognitionError === 'not-allowed' || recognitionError === 'service-not-allowed') {
      announce('Microphone access is blocked. Please allow microphone access for EchoSight in your browser, then reopen the workspace.');
    } else if (recognitionError === 'audio-capture') {
      announce('The microphone is not available. Check that another app is not using it.');
    } else if (recognitionError === 'network') {
      announce('Voice recognition needs an internet connection. Please reconnect and turn voice commands back on.');
    }
  }, [recognitionError, announce]);

  const handleVoiceButton = () => {
    const starting = !isListening;
    toggleListening();
    announce(starting ? 'Voice commands are starting.' : 'Voice commands are off.', { speak: starting });
  };

  const handleUploadClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      announce('Selected file is not an image.');
      return;
    }

    announce('Loading uploaded image...');
    const reader = new FileReader();
    reader.onload = () => {
      const base64Data = reader.result;
      setCapturedPreview(base64Data);
      announce('Image loaded. Analyzing image now...');
      if (onImageCaptured) {
        onImageCaptured(base64Data);
      }
    };
    reader.onerror = () => {
      announce('Failed to read selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const hasApiKey = Boolean(apiKey && apiKey.trim().length > 0);

  return (
    <div className="flex flex-col h-full w-full max-w-4xl mx-auto space-y-4">
      {/* Screen reader live announcements */}
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {!isAnalyzing && localPreparationStatus && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="flex items-center gap-3 rounded-xl border border-cyan-400/20 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-100"
        >
          <Sparkles className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
          <span>{localPreparationStatus}</span>
        </div>
      )}

      {/* Mode and API Key Notification Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-cyan-400/20 text-cyan-300 flex items-center justify-center font-bold">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <span className="text-xs text-gray-400 block font-semibold uppercase tracking-wider">
              Active Mode
            </span>
            <h2 className="text-lg font-bold text-white tracking-wide">
              {modeTitle}
            </h2>
          </div>
        </div>

        {/* Live Status and Voice Control */}
        <div className="flex items-center gap-3">
          {voiceSupported && (
            <button
              type="button"
              onClick={handleVoiceButton}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                isListening
                  ? 'bg-cyan-400/20 text-cyan-300 border-cyan-400/50 shadow-sm shadow-cyan-400/20'
                  : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
              }`}
              aria-label={isListening ? 'Voice commands are listening. Activate to turn them off.' : 'Turn on hands-free voice commands'}
              aria-pressed={isListening}
              title={isListening ? 'Say start camera, capture, stop camera, or voice status.' : 'Turn on voice commands'}
            >
              {isListening ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
                  <Mic className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                  <span>Voice ready</span>
                </>
              ) : (
                <>
                  <MicOff className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                  <span>Voice off</span>
                </>
              )}
            </button>
          )}

          <div className="flex items-center gap-2">
            <span
              className={`w-3 h-3 rounded-full ${
                isActive ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'
              }`}
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-gray-300">
              {isActive ? 'Camera Live' : 'Camera Standby'}
            </span>
          </div>
        </div>
      </div>

      {voiceSupportChecked && !voiceSupported && (
        <div role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          Voice commands are unavailable in this browser. Use a screen reader and keyboard controls.
        </div>
      )}
      {recognitionError && ['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(recognitionError) && (
        <div role="alert" className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          {recognitionError === 'not-allowed' || recognitionError === 'service-not-allowed'
            ? 'Microphone access is blocked. Allow microphone access for EchoSight, then reopen voice commands.'
            : recognitionError === 'audio-capture'
              ? 'The microphone is unavailable. Check whether another app is using it.'
              : 'Voice recognition needs an internet connection.'}
        </div>
      )}

      {/* Voice Recognized Toast */}
      {isListening && lastCommand && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center gap-2 py-1.5 px-4 bg-cyan-500/15 border border-cyan-400/30 rounded-xl text-cyan-200 text-xs font-medium animate-in fade-in"
        >
          <Mic className="w-3.5 h-3.5 text-cyan-400 animate-pulse" aria-hidden="true" />
          <span>Heard voice command: <strong>"{lastCommand}"</strong></span>
        </div>
      )}

      {/* Keyless browser analysis is available; Gemini remains optional. */}
      {!hasApiKey && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-cyan-500/10 border border-cyan-400/25 text-cyan-100 backdrop-blur-md"
        >
          <div className="flex items-center gap-3">
            <Sparkles className="w-5 h-5 text-cyan-300 flex-shrink-0" aria-hidden="true" />
            <p className="text-sm">
              <strong>Analysis works without a key.</strong> Browser AI detects common objects and reads visible text on this device.
            </p>
          </div>
          <Link
            to="/app/settings"
            className="flex-shrink-0 px-4 py-2 text-xs font-bold bg-cyan-300 text-midnight-950 rounded-xl hover:bg-cyan-200 transition-colors focus-visible:outline-2 focus-visible:outline-white"
          >
            Optional Gemini
          </Link>
        </div>
      )}

      {/* Main Viewfinder / Camera Feed Container */}
      <div className="relative flex-1 min-h-[360px] md:min-h-[460px] rounded-3xl overflow-hidden bg-black border border-white/10 shadow-2xl flex items-center justify-center" data-theme-surface="dark">
        {/* Real Video Element */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            isActive ? 'opacity-100' : 'opacity-0 absolute'
          }`}
          aria-label="Live camera view"
        />

        {/* Hidden Canvas used for high-res screen capture */}
        <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

        {/* Active Viewfinder Overlays */}
        {isActive && <div className="viewfinder-overlay" aria-hidden="true" />}

        {/* Scanning Animation Line during AI processing */}
        {isAnalyzing && (
          <div
            className="scan-line z-20"
            aria-hidden="true"
            role="progressbar"
            aria-label="Analyzing image"
          />
        )}

        {/* Analyzing Spinner Overlay */}
        {isAnalyzing && (
          <div className="absolute inset-0 z-30 bg-midnight-950/60 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-12 h-12 text-cyan-400 animate-spin" aria-hidden="true" />
            <p className="text-base font-semibold text-cyan-300 animate-pulse" role="status" aria-live="polite" aria-atomic="true">
              {analysisStatus || 'Analyzing image…'}
            </p>
          </div>
        )}

        {/* Camera inactive state: one clear choice, with image upload as an alternative */}
        {!isActive && (
          <div className="relative z-10 w-full max-w-lg p-6 sm:p-8 flex flex-col items-center text-center gap-5">
            {(capturedPreview || lastCapturedImage) ? (
              <div className="relative w-full aspect-video max-h-64 rounded-2xl overflow-hidden border border-white/15 bg-white/5">
                <img
                  src={capturedPreview || lastCapturedImage}
                  alt="Most recent image selected for description"
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-3 left-3 px-2.5 py-1 bg-black/75 backdrop-blur-md rounded-lg text-xs text-cyan-200 font-medium">
                  Recent image
                </span>
              </div>
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-cyan-400/10 border border-cyan-300/20 text-cyan-300 flex items-center justify-center">
                <Camera className="w-8 h-8" aria-hidden="true" />
              </div>
            )}

            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-[0.18em] font-semibold text-cyan-300">
                Your scene, your way
              </p>
              <h3 className="text-xl sm:text-2xl font-bold text-white">
                {(capturedPreview || lastCapturedImage) ? 'Take another look' : 'Choose how to start'}
              </h3>
              <p className="text-sm leading-relaxed text-gray-400 max-w-sm mx-auto">
                Turn on the camera for live capture, or upload a photo to hear a description.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleToggleCamera}
                className="btn-primary min-h-[48px] px-6"
                aria-label="Enable camera"
              >
                <Video className="w-5 h-5" aria-hidden="true" />
                <span>Enable camera</span>
              </button>

              <button
                type="button"
                onClick={handleUploadClick}
                className="btn-secondary min-h-[48px] px-5"
                aria-label="Upload a photo"
              >
                <Upload className="w-5 h-5" aria-hidden="true" />
                <span>Upload photo</span>
              </button>
            </div>

            <p className="text-xs text-gray-500">Your camera stays off until you enable it.</p>

            {cameraError && (
              <div
                role="alert"
                className="flex items-center gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs text-left"
              >
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-rose-400" aria-hidden="true" />
                <span>{cameraError}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Camera controls are shown only after the camera is on */}
      {isActive && (
      <div className="glass-card p-4 flex items-center justify-around gap-2 sm:gap-6 min-h-[96px]">
        {/* Toggle Camera Button */}
        <button
          type="button"
          onClick={handleToggleCamera}
          className={`flex flex-col items-center justify-center min-w-[54px] min-h-[54px] p-2 rounded-2xl transition-all focus-visible:outline-2 focus-visible:outline-cyan-400 ${
            isActive
              ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 border border-rose-500/40'
              : 'bg-white/5 text-gray-300 hover:text-white hover:bg-white/10 border border-white/10'
          }`}
          aria-label={isActive ? 'Turn off camera' : 'Turn on camera'}
          title={isActive ? 'Stop camera' : 'Start camera'}
        >
          {isActive ? (
            <VideoOff className="w-6 h-6 stroke-[2]" aria-hidden="true" />
          ) : (
            <Video className="w-6 h-6 stroke-[2]" aria-hidden="true" />
          )}
          <span className="text-[10px] font-medium mt-1">
            {isActive ? 'Stop' : 'Start'}
          </span>
        </button>

        {/* Capture & Describe: LARGE circular button (80px) */}
        <div className="relative flex items-center justify-center">
          {isActive && (
            <div className="pulse-ring w-20 h-20 pointer-events-none" aria-hidden="true" />
          )}
          <button
            type="button"
            onClick={handleCapture}
            disabled={!isActive || isAnalyzing}
            className={`w-20 h-20 rounded-full flex flex-col items-center justify-center shadow-xl transition-all transform active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400 ${
              isActive && !isAnalyzing
                ? 'bg-gradient-to-tr from-cyan-400 to-violet-400 text-midnight-950 hover:shadow-cyan-400/40 hover:scale-105 font-bold cursor-pointer'
                : 'bg-gray-800 text-gray-500 cursor-not-allowed border border-white/10'
            }`}
            aria-label="Capture image and describe scene"
            title="Capture & Describe"
          >
            {isAnalyzing ? (
              <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="w-8 h-8 stroke-[2.5]" aria-hidden="true" />
            )}
            <span className="text-[10px] font-semibold mt-1">{isAnalyzing ? 'Working' : 'Capture'}</span>
          </button>
        </div>

        {/* Switch Camera Button (flip camera) */}
        <button
          type="button"
          onClick={handleSwitchCamera}
          disabled={!isActive || isAnalyzing}
          className={`flex flex-col items-center justify-center min-w-[54px] min-h-[54px] p-2 rounded-2xl transition-all focus-visible:outline-2 focus-visible:outline-cyan-400 ${
            isActive && !isAnalyzing
              ? 'bg-white/5 text-gray-300 hover:text-white hover:bg-white/10 border border-white/10'
              : 'bg-white/5 text-gray-600 cursor-not-allowed border border-transparent'
          }`}
          aria-label="Switch front or back camera"
          title="Switch Camera"
        >
          <RefreshCw className="w-6 h-6 stroke-[2]" aria-hidden="true" />
          <span className="text-[10px] font-medium mt-1">Flip</span>
        </button>

        {/* Voice Command Button */}
        {voiceSupported && (
          <button
            type="button"
            onClick={toggleListening}
            className={`flex flex-col items-center justify-center min-w-[54px] min-h-[54px] p-2 rounded-2xl transition-all focus-visible:outline-2 focus-visible:outline-cyan-400 ${
              isListening
                ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/50 shadow-md shadow-cyan-400/20 animate-pulse'
                : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10 border border-white/10'
            }`}
            aria-label={isListening ? 'Disable voice command control' : 'Enable voice command control (Say "Capture")'}
            title={isListening ? 'Voice Commands Active (Say "Capture")' : 'Voice Command Control'}
          >
            {isListening ? (
              <Mic className="w-6 h-6 stroke-[2] text-cyan-400" aria-hidden="true" />
            ) : (
              <MicOff className="w-6 h-6 stroke-[2]" aria-hidden="true" />
            )}
            <span className="text-[10px] font-medium mt-1">
              {isListening ? 'Listening' : 'Voice'}
            </span>
          </button>
        )}

        {/* Upload Image Button */}
        <button
          type="button"
          onClick={handleUploadClick}
          disabled={isAnalyzing}
          className="flex flex-col items-center justify-center min-w-[54px] min-h-[54px] p-2 rounded-2xl bg-white/5 text-gray-300 hover:text-white hover:bg-white/10 border border-white/10 transition-all focus-visible:outline-2 focus-visible:outline-cyan-400"
          aria-label="Upload image from file"
          title="Upload Image"
        >
          <Upload className="w-6 h-6 stroke-[2]" aria-hidden="true" />
          <span className="text-[10px] font-medium mt-1">Upload</span>
        </button>

      </div>
      )}

      {/* Keep the picker mounted while the camera is off */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
    </div>
  );
}
