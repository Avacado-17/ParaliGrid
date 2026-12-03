export interface VoiceLike {
  lang: string;
  name?: string;
  default?: boolean;
}

const VOICE_LANG_PRIORITY = ['ur-pk', 'ur', 'hi-in', 'hi', 'en-gb', 'en'];

export function selectPreferredVoice<T extends VoiceLike>(voices: readonly T[]): T | null {
  if (!voices || voices.length === 0) return null;

  for (const target of VOICE_LANG_PRIORITY) {
    const exact = voices.find((v) => v.lang.toLowerCase().replace('_', '-') === target);
    if (exact) return exact;

    const prefix = voices.find((v) =>
      v.lang.toLowerCase().replace('_', '-').startsWith(`${target}-`) ||
      v.lang.toLowerCase().replace('_', '-') === target
    );
    if (prefix) return prefix;
  }

  return voices.find((v) => v.default) ?? voices[0] ?? null;
}

export function estimateSpeechSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(4, Math.min(45, Math.round(words * 0.45)));
}

export function formatAudioDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.max(0, Math.round(seconds % 60));
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}
