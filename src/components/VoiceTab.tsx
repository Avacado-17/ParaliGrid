import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCheck,
  CheckCircle2,
  Clock,
  Loader2,
  LocateFixed,
  MapPin,
  Mic,
  Play,
  RotateCcw,
  Send,
  Square,
  Truck,
} from 'lucide-react';
import type { SystemState, VillagePin } from '../shared/types';
import { VoiceReplyPlayer } from './VoiceReplyPlayer';
import { useVoicePlayback } from '../utils/useVoicePlayback';

interface VoiceTabProps {
  state: SystemState;
  selectedPin: VillagePin;
  onSelectPin: (pin: VillagePin) => void;
  onUseCurrentGps: () => void;
  isLocating: boolean;
  gpsStatus: string | null;
  onResetToPunjabBelt: () => void;
  onTriggerPreset: (presetKey: 'muridke4' | 'ksk5') => Promise<void>;
  onSubmitVoice: (payload: {
    audioBlob?: Blob;
    audioBase64?: string;
    mimeType?: string;
    textHint?: string;
  }) => Promise<void>;
  isSubmitting: boolean;
  errorMsg: string | null;
  safeOfflineFallback: boolean;
}

const MAX_AUDIO_UPLOAD_BYTES = Math.floor(3.5 * 1024 * 1024);
const MAX_RECORD_SECONDS = 120;

const WAVEFORM_BARS = [35, 65, 45, 90, 55, 78, 40, 88, 62, 50, 82, 42, 70, 48, 86, 54, 38, 68, 44, 60];

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const VoiceTab: React.FC<VoiceTabProps> = ({
  state,
  selectedPin,
  onSelectPin,
  onUseCurrentGps,
  isLocating,
  gpsStatus,
  onResetToPunjabBelt,
  onTriggerPreset,
  onSubmitVoice,
  isSubmitting,
  errorMsg,
  safeOfflineFallback,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [showTextEntry, setShowTextEntry] = useState(false);
  const [manualText, setManualText] = useState('');
  const [micWarning, setMicWarning] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const { playingId, togglePlayback } = useVoicePlayback();

  const { activeCluster, messages, villagePins } = state;
  const progressPct = Math.min(
    100,
    Math.round((activeCluster.totalTonnes / activeCluster.thresholdTonnes) * 100)
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const stopRecordingAndSend = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setMicWarning(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicWarning('Microphone unavailable here — type Urdu/Roman Urdu below or tap a quick sample.');
      setShowTextEntry(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      let recorder: MediaRecorder;
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 32000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      } catch {
        recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      }

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) {
          setMicWarning('Recording was too short. Hold or tap longer, or use a quick sample.');
          return;
        }
        if (blob.size > MAX_AUDIO_UPLOAD_BYTES) {
          setMicWarning('Recording exceeded 3.5 MB upload limit. Please record a shorter message.');
          return;
        }
        await onSubmitVoice({
          audioBlob: blob,
          mimeType: blob.type || 'audio/webm',
          textHint: `${selectedPin.label}`,
        });
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          const next = s + 1;
          if (next >= MAX_RECORD_SECONDS) {
            stopRecordingAndSend();
          }
          return next;
        });
      }, 1000);
    } catch {
      setMicWarning('Microphone permission denied. Type Roman Urdu below or tap a quick sample.');
      setShowTextEntry(true);
    }
  };

  const handleMicClick = async () => {
    if (isSubmitting) return;
    if (isRecording) {
      stopRecordingAndSend();
    } else {
      await startRecording();
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim() || isSubmitting) return;
    await onSubmitVoice({ textHint: manualText.trim() });
    setManualText('');
  };

  const runningSummary = activeCluster.agentTrace.find((s) => s.status === 'running')?.summary;

  return (
    <div className="flex flex-col gap-3 px-3.5 pt-3 pb-3.5 bg-transparent min-h-full">
      {/* Cluster accumulation progress */}
      <section
        aria-label="Cluster Queue Status"
        className="rounded-xl border border-[#C5D3CA] bg-white p-3 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium text-[#5C645E]">
              {activeCluster.verification
                ? '25t Verified & Settled'
                : activeCluster.unlocked
                  ? '25t Pickup Unlocked'
                  : state.isRelocatedZone
                    ? `${selectedPin.label.split('(')[0].trim()} Cluster Queue`
                    : 'Muridke–KSK Cluster Queue'}
            </p>
            <p className="mt-0.5 text-base font-bold text-[#111827] font-mono tabular-nums">
              {activeCluster.totalTonnes.toFixed(1)}t{' '}
              <span className="text-[11px] font-normal text-[#5C645E]">
                / {activeCluster.thresholdTonnes.toFixed(0)}t · {activeCluster.totalAcres} ac
              </span>
            </p>
          </div>
          <div className="text-right">
            {activeCluster.verification ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#064E3B] px-2 py-0.5 text-[11px] font-semibold text-white font-mono tabular-nums">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" strokeWidth={1.75} />
                Settled
              </span>
            ) : activeCluster.unlocked && activeCluster.winner ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] px-2 py-0.5 text-[11px] font-semibold text-[#047857] font-mono tabular-nums">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.75} />
                ETA ~{activeCluster.winner.etaMinutes}m
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 text-[11px] font-semibold text-[#B45309] font-mono tabular-nums">
                <Clock className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={1.75} />
                {activeCluster.tonnesNeeded.toFixed(1)}t needed
              </span>
            )}
          </div>
        </div>

        <div className="mt-2 h-1.5 w-full rounded-full bg-[#EAEFEA] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              activeCluster.unlocked ? 'bg-[#059669]' : 'bg-[#D97706]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </section>

      {/* GPS Village Pin selector + Live GPS + Reset to Punjab Rice Belt */}
      <section className="rounded-xl border border-[#C5D3CA] bg-white p-3 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor="village-pin-select"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111827]"
          >
            <MapPin className="w-3.5 h-3.5 text-[#075E54]" strokeWidth={1.75} />
            <span>GPS Village Pin</span>
          </label>
          <span className="text-[11px] font-medium text-[#5C645E]">
            {state.isRelocatedZone ? 'Relocated Zone (3–6 km)' : 'Punjab Rice Belt'}
          </span>
        </div>

        <div className="flex items-stretch gap-1.5">
          <select
            id="village-pin-select"
            value={selectedPin.id}
            onChange={(e) => {
              const found = villagePins.find((p) => p.id === e.target.value);
              if (found) onSelectPin(found);
            }}
            className="min-w-0 flex-1 min-h-[40px] rounded-lg border border-[#D5DDD3] bg-[#F7FAF7] px-2.5 text-xs font-medium text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#059669]"
          >
            {!villagePins.some((p) => p.id === selectedPin.id) && (
              <option value={selectedPin.id}>{selectedPin.label}</option>
            )}
            {villagePins.map((pin) => (
              <option key={pin.id} value={pin.id}>
                {pin.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onUseCurrentGps}
            disabled={isLocating || isSubmitting}
            aria-label="Use My Live GPS"
            className="min-h-[40px] shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-[#D5DDD3] bg-white px-2.5 text-xs font-semibold text-[#075E54] hover:bg-[#ECFDF5] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <LocateFixed className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{isLocating ? 'Locating...' : 'Use My Live GPS'}</span>
          </button>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[10px] font-mono tabular-nums text-[#5C645E] truncate">
            {gpsStatus || `Pin: ${selectedPin.sublabel}`}
          </p>
          <button
            type="button"
            onClick={onResetToPunjabBelt}
            disabled={isSubmitting}
            aria-label="Reset to Punjab Rice Belt"
            className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              state.isRelocatedZone || selectedPin.id !== 'PIN-MURIDKE'
                ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] hover:bg-amber-100'
                : 'border-[#D5DDD3] bg-[#F7FAF7] text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
            <span>Punjab Belt</span>
          </button>
        </div>
      </section>

      {/* Authentic WhatsApp Warm Sand Chat Area (#EFEAE2, #D9FDD3 outgoing, #FFFFFF + 3px #10B981 incoming) */}
      <section aria-label="WhatsApp Status Feed" className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="text-xs font-semibold text-[#1F2937]">WhatsApp Clearing Feed</h3>
          {activeCluster.unlocked && activeCluster.winner && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#075E54] font-mono tabular-nums">
              <Truck className="w-3.5 h-3.5" strokeWidth={1.75} />
              ETA ~{activeCluster.winner.etaMinutes}m
            </span>
          )}
        </div>

        <div className="rounded-xl border border-[#C5D3CA] bg-[#EFEAE2] p-3 flex flex-col gap-2.5 min-h-[140px] shadow-sm">
          {messages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#C7C2B8] bg-white/85 px-3 py-3 text-xs text-[#5C645E] text-center my-auto">
              Feed cleared — {state.farms.length} waiting farms (
              <span className="font-mono tabular-nums">{activeCluster.totalTonnes.toFixed(1)}t</span>
              ) ready in queue. Tap a sample chip or record Urdu voice below.
            </div>
          ) : (
            messages.map((msg) => {
              const isFarmer = msg.sender === 'farmer';
              const isDriver = msg.sender === 'driver';
              return (
                <article
                  key={msg.id}
                  className={`rounded-xl px-3 py-2 text-xs shadow-2xs border ${
                    isFarmer
                      ? 'ml-6 border-[#B8E6B0] bg-[#D9FDD3] text-[#111827] rounded-tr-xs'
                      : 'mr-4 border-[#D5DDD3] border-l-[3px] border-l-[#10B981] bg-white text-[#111827] rounded-tl-xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span
                      className={`font-semibold ${
                        isFarmer
                          ? 'text-[#075E54]'
                          : isDriver
                            ? 'text-[#047857]'
                            : 'text-[#075E54]'
                      }`}
                    >
                      {msg.title}
                    </span>
                    <span className="font-mono tabular-nums text-[#6B7280]">{msg.timestamp}</span>
                  </div>

                  {isFarmer && (
                    <div
                      aria-hidden="true"
                      className="mt-1.5 mb-1.5 flex items-center gap-2 rounded-lg bg-[#C3F1BC]/80 px-2 py-1.5"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#075E54] text-white">
                        <Play className="w-3 h-3 fill-current ml-0.5" strokeWidth={1.75} />
                      </span>
                      <div className="flex flex-1 items-center gap-[2px] h-4">
                        {WAVEFORM_BARS.map((heightPct, idx) => (
                          <span
                            key={idx}
                            className="flex-1 rounded-full bg-[#075E54]/75"
                            style={{ height: `${heightPct}%` }}
                          />
                        ))}
                      </div>
                      <span className="font-mono tabular-nums text-[9px] text-[#075E54] font-semibold">
                        0:06
                      </span>
                    </div>
                  )}

                  {!isFarmer && (
                    <VoiceReplyPlayer
                      message={msg.body}
                      isPlaying={playingId === msg.id}
                      onToggle={() => togglePlayback(msg.id, msg.body)}
                      variant="incoming"
                      compact
                    />
                  )}

                  <p className="mt-1 text-[12px] leading-relaxed text-[#1F2937]">{msg.body}</p>

                  <div className="mt-1 flex items-center justify-between gap-2">
                    {msg.meta ? (
                      <p className="text-[10px] font-mono tabular-nums text-[#4B5563] truncate">
                        {msg.meta}
                      </p>
                    ) : (
                      <span />
                    )}
                    {isFarmer && (
                      <CheckCheck
                        className="w-3.5 h-3.5 text-[#075E54] shrink-0"
                        strokeWidth={1.75}
                        aria-label="Delivered"
                      />
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* Preset Chips + Tactile Emerald Record Urdu Voice Control */}
      <section
        aria-label="Quick Sample Requests"
        className="rounded-xl border border-[#C5D3CA] bg-white p-3 shadow-sm flex flex-col gap-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-[#5C645E]">Quick Voice Samples</p>
          <span className="text-[10px] text-[#5C645E]">
            {safeOfflineFallback ? 'Offline Fallback' : 'Live Gemini Voice'}
          </span>
        </div>

        {/* Subtle Secondary Pill Chips right above mic bar */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onTriggerPreset('muridke4')}
            className="min-h-[34px] flex-1 inline-flex items-center justify-between gap-1.5 rounded-full border border-[#D5DDD3] bg-[#F7FAF7] px-3 py-1 text-[11px] font-medium text-[#111827] hover:border-[#059669]/50 hover:bg-[#ECFDF5] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <span className="truncate">Muridke 4 Acres - Urgent 2 Days</span>
            <span className="font-mono tabular-nums text-[10px] font-semibold text-[#047857]">
              +6.4t
            </span>
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onTriggerPreset('ksk5')}
            className="min-h-[34px] flex-1 inline-flex items-center justify-between gap-1.5 rounded-full border border-[#D5DDD3] bg-[#F7FAF7] px-3 py-1 text-[11px] font-medium text-[#111827] hover:border-[#059669]/50 hover:bg-[#ECFDF5] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <span className="truncate">KSK 5 Acres - 3 Days</span>
            <span className="font-mono tabular-nums text-[10px] font-semibold text-[#047857]">
              +8.0t
            </span>
          </button>
        </div>

        {/* Tactile Thumb-Sized Record Button (Vibrant #059669 hover #047857 -> Solid #DC2626 when active) */}
        <button
          type="button"
          onClick={handleMicClick}
          disabled={isSubmitting}
          aria-label={isRecording ? 'Stop Voice Recording' : 'Hold / Tap to Record Urdu Voice'}
          className={`min-h-[48px] w-full flex items-center justify-center gap-2.5 rounded-xl px-4 text-sm font-semibold text-white transition-colors active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#059669] focus-visible:ring-offset-2 ${
            isRecording
              ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
              : 'bg-[#059669] hover:bg-[#047857]'
          } ${isSubmitting ? 'opacity-70 cursor-wait' : ''}`}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={1.75} />
              <span className="truncate text-xs">{runningSummary || 'Processing voice request...'}</span>
            </>
          ) : isRecording ? (
            <>
              <Square className="w-4 h-4 fill-current shrink-0" strokeWidth={1.75} />
              <span>Recording Urdu Voice — Tap to Send</span>
              <span className="ml-1 rounded bg-black/20 px-1.5 py-0.5 font-mono tabular-nums text-xs">
                {formatTimer(recordSeconds)}
              </span>
            </>
          ) : (
            <>
              <Mic className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span>Hold / Tap to Record Urdu Voice</span>
            </>
          )}
        </button>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C645E]">
          <span>Speak gaon, acres, and sowing days</span>
          <button
            type="button"
            onClick={() => setShowTextEntry((v) => !v)}
            className="font-medium text-[#075E54] underline underline-offset-2 hover:text-[#047857] cursor-pointer"
          >
            {showTextEntry ? 'Hide text input' : 'Type Roman Urdu'}
          </button>
        </div>

        {showTextEntry && (
          <form onSubmit={handleManualSubmit} className="flex w-full gap-2">
            <input
              type="text"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="e.g. Muridke 4 acre parali, 2 din mein bijai"
              aria-label="Roman Urdu voice text input"
              className="flex-1 min-h-[42px] rounded-lg border border-[#D5DDD3] bg-[#F7FAF7] px-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#059669]"
            />
            <button
              type="submit"
              disabled={isSubmitting || !manualText.trim()}
              aria-label="Send voice text request"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg bg-[#059669] px-3 text-white font-semibold hover:bg-[#047857] disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </form>
        )}

        {(micWarning || errorMsg) && (
          <p role="alert" className="text-xs font-medium text-[#B45309]">
            {errorMsg || micWarning}
          </p>
        )}
      </section>
    </div>
  );
};
