import React from 'react';
import { Play, Square, Volume2 } from 'lucide-react';
import { estimateSpeechSeconds, formatAudioDuration } from '../utils/speechVoice';

const REPLY_WAVEFORM_BARS = [38, 68, 48, 86, 56, 76, 42, 92, 64, 52, 80, 44, 72, 50, 84, 58, 40, 70];

interface VoiceReplyPlayerProps {
  message: string;
  isPlaying: boolean;
  onToggle: () => void;
  variant?: 'incoming' | 'mint';
  compact?: boolean;
}

export const VoiceReplyPlayer: React.FC<VoiceReplyPlayerProps> = ({
  message,
  isPlaying,
  onToggle,
  variant = 'incoming',
  compact = false,
}) => {
  const durationLabel = formatAudioDuration(estimateSpeechSeconds(message));
  const isMint = variant === 'mint';

  return (
    <div
      className={`mt-1.5 mb-1.5 flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
        isMint
          ? 'border-[#A7DC9F] bg-[#C3F1BC]/75'
          : 'border-[#D5DDD3] bg-[#F7FAF7]'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={isPlaying}
        aria-label={isPlaying ? 'Stop voice reply' : 'Play voice reply'}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          compact ? 'min-h-[30px] text-[10.5px]' : 'min-h-[32px] text-[11px]'
        } ${
          isPlaying
            ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
            : 'bg-[#075E54] text-white hover:bg-[#064E46]'
        }`}
      >
        {isPlaying ? (
          <>
            <Square className="w-3 h-3 fill-current shrink-0" strokeWidth={1.75} />
            <span>Stop</span>
          </>
        ) : (
          <>
            <Play className="w-3 h-3 fill-current shrink-0" strokeWidth={1.75} />
            <span>Play Voice Reply</span>
          </>
        )}
      </button>

      <div
        aria-hidden="true"
        className="flex flex-1 items-center gap-[2px] h-5 px-0.5 overflow-hidden"
      >
        {REPLY_WAVEFORM_BARS.map((heightPct, idx) => (
          <span
            key={idx}
            className={`flex-1 rounded-full transition-all duration-200 ${
              isPlaying
                ? 'bg-[#059669] parali-wave-bar-active'
                : isMint
                  ? 'bg-[#075E54]/65'
                  : 'bg-[#075E54]/45'
            }`}
            style={{
              height: `${heightPct}%`,
              animationDelay: isPlaying ? `${(idx % 6) * 110}ms` : undefined,
            }}
          />
        ))}
      </div>

      <span className="inline-flex items-center gap-1 shrink-0 font-mono tabular-nums text-[10px] font-semibold text-[#075E54]">
        <Volume2 className={`w-3 h-3 ${isPlaying ? 'animate-pulse text-[#059669]' : ''}`} strokeWidth={1.75} />
        <span>{durationLabel}</span>
      </span>
    </div>
  );
};
