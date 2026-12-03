import { useCallback, useEffect, useRef, useState } from 'react';
import {
  estimateSpeechSeconds,
  isSpeechSynthesisSupported,
  selectPreferredVoice,
} from './speechVoice';

export function useVoicePlayback() {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const tokenRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);

  const clearFallbackTimer = () => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  };

  const stopPlayback = useCallback(() => {
    tokenRef.current += 1;
    clearFallbackTimer();
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors
      }
    }
    setPlayingId(null);
  }, []);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      clearFallbackTimer();
      if (isSpeechSynthesisSupported()) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore browser cleanup errors
        }
      }
    };
  }, []);

  const startTimedPlaybackFallback = (
    id: string,
    text: string,
    token: number
  ) => {
    clearFallbackTimer();
    const durationMs = Math.min(12000, estimateSpeechSeconds(text) * 1000);
    setPlayingId(id);
    fallbackTimerRef.current = window.setTimeout(() => {
      if (tokenRef.current === token) {
        setPlayingId(null);
      }
    }, durationMs);
  };

  const togglePlayback = useCallback(
    (id: string, text: string) => {
      if (playingId === id) {
        stopPlayback();
        return;
      }

      const trimmed = text.trim();
      if (!trimmed) return;

      tokenRef.current += 1;
      clearFallbackTimer();
      const currentToken = tokenRef.current;

      if (!isSpeechSynthesisSupported()) {
        startTimedPlaybackFallback(id, trimmed, currentToken);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(trimmed);
        const voices = window.speechSynthesis.getVoices();
        const preferredVoice = selectPreferredVoice(voices);
        if (preferredVoice) {
          utterance.voice = preferredVoice;
          utterance.lang = preferredVoice.lang;
        } else {
          utterance.lang = 'ur-PK';
        }
        utterance.rate = 0.95;

        utterance.onend = () => {
          if (tokenRef.current === currentToken) {
            clearFallbackTimer();
            setPlayingId(null);
          }
        };
        utterance.onerror = (event) => {
          if (tokenRef.current !== currentToken) return;
          const errCode = (event as SpeechSynthesisErrorEvent | undefined)?.error;
          if (errCode === 'canceled' || errCode === 'interrupted') {
            setPlayingId(null);
            return;
          }
          // Device/container lacks OS TTS daemon: keep visual audio playback running until duration ends or user clicks Stop
          startTimedPlaybackFallback(id, trimmed, currentToken);
        };

        setPlayingId(id);
        window.speechSynthesis.speak(utterance);
      } catch {
        startTimedPlaybackFallback(id, trimmed, currentToken);
      }
    },
    [playingId, stopPlayback]
  );

  return {
    playingId,
    togglePlayback,
    stopPlayback,
  };
}
