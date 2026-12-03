import { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, RotateCcw, ShieldAlert, Smartphone } from 'lucide-react';
import {
  INITIAL_MESSAGES,
  SEED_BUYERS,
  SEED_FARMS,
  SEED_HOTSPOTS,
  SEED_OPERATORS,
  VILLAGE_PINS,
} from './shared/seedData';
import {
  buildRelocatedEntities,
  evaluateLogistics,
  shouldRelocateForPin,
  verifyAndSettleCluster,
} from './shared/logisticsEngine';
import type { FarmRequest, SystemState, VillagePin } from './shared/types';
import { MobileAppShell, type MobileTabKey } from './components/MobileAppShell';
import { ControlTower } from './components/ControlTower';
import { OfflineIndicator, PWAInstallButton } from './components/PWAStatus';

function buildClientFallbackState(clearMessages = false): SystemState {
  const farms = SEED_FARMS.map((f) => ({ ...f }));
  const { updatedFarms, result } = evaluateLogistics(
    farms,
    SEED_OPERATORS,
    SEED_BUYERS,
    farms[0],
    'initial'
  );
  return {
    farms: updatedFarms,
    operators: SEED_OPERATORS,
    buyers: SEED_BUYERS,
    hotspots: SEED_HOTSPOTS,
    villagePins: VILLAGE_PINS,
    activePin: VILLAGE_PINS[0],
    isRelocatedZone: false,
    activeCluster: result,
    messages: clearMessages ? [] : [...INITIAL_MESSAGES],
    lastParserMode: 'initial',
    lastUpdatedAt: new Date().toISOString(),
  };
}

function buildOfflineRelocatedState(
  prev: SystemState,
  params: { lat: number; lng: number; label: string; source: 'gps' | 'map' | 'preset-pin'; pinId?: string }
): SystemState {
  const newPin: VillagePin = {
    id:
      params.source === 'gps'
        ? 'PIN-GPS-LIVE'
        : params.source === 'preset-pin' && params.pinId
          ? params.pinId
          : 'PIN-MAP-TAP',
    label: params.label,
    sublabel: `${params.lat.toFixed(4)} N, ${params.lng.toFixed(4)} E`,
    lat: params.lat,
    lng: params.lng,
  };

  if (shouldRelocateForPin(params.lat, params.lng, params.source)) {
    const relocated = buildRelocatedEntities(
      params.lat,
      params.lng,
      params.label,
      SEED_FARMS,
      SEED_OPERATORS,
      SEED_BUYERS
    );
    const { updatedFarms, result } = evaluateLogistics(
      relocated.farms,
      relocated.operators,
      relocated.buyers,
      relocated.farms[0],
      'initial'
    );
    return {
      ...prev,
      farms: updatedFarms,
      operators: relocated.operators,
      buyers: relocated.buyers,
      activePin: newPin,
      isRelocatedZone: true,
      activeCluster: result,
      lastUpdatedAt: new Date().toISOString(),
    };
  }

  return {
    ...prev,
    activePin: newPin,
    isRelocatedZone: false,
    lastUpdatedAt: new Date().toISOString(),
  };
}

const MAX_CLIENT_AUDIO_BYTES = Math.floor(3.5 * 1024 * 1024);

export default function App() {
  const [state, setState] = useState<SystemState>(() => buildClientFallbackState());
  const [waitingFarms, setWaitingFarms] = useState<FarmRequest[]>(() =>
    SEED_FARMS.map((f) => ({ ...f }))
  );
  const [activeTab, setActiveTab] = useState<MobileTabKey>('voice');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [desktopMode, setDesktopMode] = useState<'stage' | 'mobile'>('stage');
  const [safeOfflineFallback, setSafeOfflineFallback] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );

  const selectedPin = state.activePin;
  const activePhotoUrlRef = useRef<string | null>(null);

  const revokeActivePhotoUrl = useCallback(() => {
    if (activePhotoUrlRef.current) {
      URL.revokeObjectURL(activePhotoUrlRef.current);
      activePhotoUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeActivePhotoUrl();
    };
  }, [revokeActivePhotoUrl]);

  const commitState = useCallback((nextState: SystemState) => {
    setState(nextState);
    setWaitingFarms(nextState.farms.map((f) => ({ ...f })));
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setIsDesktopViewport(window.innerWidth >= 1024);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const fetchState = useCallback(async () => {
    try {
      const resp = await fetch('/api/state');
      if (!resp.ok) return;
      const data = (await resp.json()) as SystemState;
      commitState(data);
    } catch {
      // Keep client cached state if offline
    }
  }, [commitState]);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  const relocatePin = async (params: {
    lat: number;
    lng: number;
    label: string;
    source: 'gps' | 'map' | 'preset-pin';
    pinId?: string;
  }) => {
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/relocate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...params,
          waitingFarms,
          operators: state.operators,
          buyers: state.buyers,
          isRelocatedZone: state.isRelocatedZone,
          lastParserMode: state.lastParserMode,
          messages: state.messages,
        }),
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to relocate pin');
      }
      const nextState = (await resp.json()) as SystemState;
      commitState(nextState);
      if (nextState.isRelocatedZone) {
        setGpsStatus(
          `Relocated 3 waiting farms + 1 baler + 1 bio-coal buyer within 3–6 km of ${nextState.activePin.sublabel}`
        );
      } else {
        setGpsStatus(`Pin active in Punjab corridor: ${nextState.activePin.sublabel}`);
      }
    } catch {
      const offlineNext = buildOfflineRelocatedState(state, params);
      commitState(offlineNext);
      setGpsStatus(`Offline pin updated: ${params.lat.toFixed(4)} N, ${params.lng.toFixed(4)} E`);
    }
  };

  const handleSelectPin = (pin: VillagePin) => {
    void relocatePin({
      lat: pin.lat,
      lng: pin.lng,
      label: pin.label,
      source: 'preset-pin',
      pinId: pin.id,
    });
  };

  const handleMapTap = (lat: number, lng: number) => {
    void relocatePin({
      lat,
      lng,
      label: `Map Pin (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
      source: 'map',
    });
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS unavailable in this browser — tap anywhere on the Map tab to move your pin.');
      return;
    }
    setIsLocating(true);
    setGpsStatus('Locating your live GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        await relocatePin({
          lat: latitude,
          lng: longitude,
          label: `Live GPS (${latitude.toFixed(3)}, ${longitude.toFixed(3)})`,
          source: 'gps',
        });
        setIsLocating(false);
      },
      () => {
        setIsLocating(false);
        setGpsStatus('Location permission denied — tap anywhere on the Map tab to place your pin.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const consumeIntakeStream = async (resp: Response) => {
    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData.error || 'Agent intake & dispatch failed');
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/x-ndjson') || !resp.body) {
      const nextState = (await resp.json()) as SystemState;
      commitState(nextState);
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const event = JSON.parse(trimmed) as
          | { type: 'stage'; agentTrace: SystemState['activeCluster']['agentTrace'] }
          | { type: 'done'; state: SystemState }
          | { type: 'error'; error: string };

        if (event.type === 'stage') {
          setState((prev) => ({
            ...prev,
            activeCluster: {
              ...prev.activeCluster,
              agentTrace: event.agentTrace,
            },
          }));
        } else if (event.type === 'done') {
          commitState(event.state);
        } else if (event.type === 'error') {
          throw new Error(event.error || 'Agent intake failed');
        }
      }
    }
  };

  const handleTriggerPreset = async (presetKey: 'muridke4' | 'ksk5') => {
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/intake-and-dispatch?stream=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetKey,
          lat: selectedPin.lat,
          lng: selectedPin.lng,
          pinLabel: selectedPin.label,
          activePin: selectedPin,
          waitingFarms,
          operators: state.operators,
          buyers: state.buyers,
          isRelocatedZone: state.isRelocatedZone,
          messages: state.messages,
          lastParserMode: state.lastParserMode,
          safeOfflineFallback,
        }),
      });
      await consumeIntakeStream(resp);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitVoice = async (payload: {
    audioBlob?: Blob;
    audioBase64?: string;
    mimeType?: string;
    textHint?: string;
  }) => {
    if (payload.audioBlob && payload.audioBlob.size > MAX_CLIENT_AUDIO_BYTES) {
      setErrorMsg('Audio recording exceeds 3.5 MB upload limit. Please keep voice notes shorter.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      let resp: Response;
      if (payload.audioBlob) {
        const formData = new FormData();
        const ext = (payload.mimeType || '').includes('mp4')
          ? 'mp4'
          : (payload.mimeType || '').includes('wav')
            ? 'wav'
            : 'webm';
        formData.append('audio', payload.audioBlob, `kissan-voice.${ext}`);
        formData.append('lat', String(selectedPin.lat));
        formData.append('lng', String(selectedPin.lng));
        formData.append('pinLabel', selectedPin.label);
        formData.append('activePin', JSON.stringify(selectedPin));
        formData.append('waitingFarms', JSON.stringify(waitingFarms));
        formData.append('operators', JSON.stringify(state.operators));
        formData.append('buyers', JSON.stringify(state.buyers));
        formData.append('isRelocatedZone', String(state.isRelocatedZone));
        formData.append('messages', JSON.stringify(state.messages));
        formData.append('lastParserMode', state.lastParserMode);
        formData.append('safeOfflineFallback', String(safeOfflineFallback));
        if (payload.textHint) formData.append('textHint', payload.textHint);

        resp = await fetch('/api/intake-and-dispatch?stream=1', {
          method: 'POST',
          body: formData,
        });
      } else {
        resp = await fetch('/api/intake-and-dispatch?stream=1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: payload.audioBase64,
            mimeType: payload.mimeType,
            textHint: payload.textHint,
            lat: selectedPin.lat,
            lng: selectedPin.lng,
            pinLabel: selectedPin.label,
            activePin: selectedPin,
            waitingFarms,
            operators: state.operators,
            buyers: state.buyers,
            isRelocatedZone: state.isRelocatedZone,
            messages: state.messages,
            lastParserMode: state.lastParserMode,
            safeOfflineFallback,
          }),
        });
      }
      await consumeIntakeStream(resp);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Voice processing failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyPickup = (params: {
    captureMethod: 'photo_upload' | 'simulated_capture';
    file?: File;
  }) => {
    if (!state.activeCluster.unlocked || !state.activeCluster.winner) {
      return;
    }
    setErrorMsg(null);
    let photoPreviewUrl: string | undefined;
    let photoFileName: string | undefined;

    if (params.captureMethod === 'photo_upload' && params.file) {
      if (!params.file.type.startsWith('image/')) {
        setErrorMsg('Please select a valid image file (JPG, PNG, WEBP).');
        return;
      }
      if (params.file.size > 10 * 1024 * 1024) {
        setErrorMsg('Photo exceeds 10 MB limit. Please pick a smaller field image.');
        return;
      }
      revokeActivePhotoUrl();
      photoPreviewUrl = URL.createObjectURL(params.file);
      activePhotoUrlRef.current = photoPreviewUrl;
      photoFileName = params.file.name.slice(0, 60);
    } else {
      revokeActivePhotoUrl();
    }

    const nextState = verifyAndSettleCluster(state, {
      captureMethod: params.captureMethod,
      photoFileName,
      photoPreviewUrl,
    });
    commitState(nextState);
  };

  const handleResetToPunjabBelt = async (resetToVoiceTab = false) => {
    revokeActivePhotoUrl();
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/reset', { method: 'POST' });
      if (resp.ok) {
        const data = (await resp.json()) as SystemState;
        commitState(data);
        setGpsStatus(resetToVoiceTab ? null : 'Reset to Punjab Rice Belt (Muridke–KSK corridor)');
        if (resetToVoiceTab) {
          setActiveTab('voice');
        }
      } else {
        commitState(buildClientFallbackState(resetToVoiceTab));
        setGpsStatus(resetToVoiceTab ? null : 'Reset to Punjab Rice Belt (Muridke–KSK corridor)');
        if (resetToVoiceTab) {
          setActiveTab('voice');
        }
      }
    } catch {
      commitState(buildClientFallbackState(resetToVoiceTab));
      setGpsStatus(resetToVoiceTab ? null : 'Reset to Punjab Rice Belt (Muridke–KSK corridor)');
      if (resetToVoiceTab) {
        setActiveTab('voice');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Mobile & Tablet (< 1024px): strict native-feeling Android mobile app
  if (!isDesktopViewport) {
    return (
      <>
        <MobileAppShell
          state={state}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          selectedPin={selectedPin}
          onSelectPin={handleSelectPin}
          onUseCurrentGps={handleUseCurrentGps}
          isLocating={isLocating}
          gpsStatus={gpsStatus}
          onMapTap={handleMapTap}
          onResetToPunjabBelt={() => handleResetToPunjabBelt(false)}
          onTriggerPreset={handleTriggerPreset}
          onSubmitVoice={handleSubmitVoice}
          onVerifyPickup={handleVerifyPickup}
          onResetDemo={() => handleResetToPunjabBelt(true)}
          safeOfflineFallback={safeOfflineFallback}
          onToggleOfflineFallback={() => setSafeOfflineFallback((v) => !v)}
          isSubmitting={isSubmitting}
          errorMsg={errorMsg}
        />
        <OfflineIndicator />
      </>
    );
  }

  // Desktop (>= 1024px): Warm Harvest-Stone Stage View with Deep Forest Navbar + Matte-Black Phone Frame
  return (
    <div className="min-h-screen flex flex-col mineral-sage-canvas text-[#111827]">
      {/* Rich Solid Deep Forest Green Desktop Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b border-[#072B20] bg-[#0B3B2C] px-6 text-white">
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/icon.svg"
            alt="ParaliGrid logo"
            className="w-7 h-7 rounded-lg ring-1 ring-white/15"
            referrerPolicy="no-referrer"
          />
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            ParaliGrid
          </span>
          <span className="inline-flex items-center gap-2 text-xs text-emerald-100/90 whitespace-nowrap">
            <span
              className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_8px_rgba(52,211,153,0.75)] shrink-0"
              aria-hidden="true"
            />
            <span>
              {state.isRelocatedZone
                ? `Active Zone · ${selectedPin.label}`
                : 'Kissan-to-Kiln · Sheikhupura–Muridke Corridor'}
            </span>
          </span>
        </div>

        {/* Mode Switcher */}
        <div
          role="group"
          aria-label="Projector View Mode"
          className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-[#072B20] p-1"
        >
          <button
            type="button"
            onClick={() => setDesktopMode('mobile')}
            aria-pressed={desktopMode === 'mobile'}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              desktopMode === 'mobile'
                ? 'bg-[#059669] text-white shadow-2xs'
                : 'text-emerald-100/80 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Mobile App Only</span>
          </button>
          <button
            type="button"
            onClick={() => setDesktopMode('stage')}
            aria-pressed={desktopMode === 'stage'}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              desktopMode === 'stage'
                ? 'bg-[#059669] text-white shadow-2xs'
                : 'text-emerald-100/80 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Stage View (Phone + Control Tower)</span>
          </button>
        </div>

        {/* Stage Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSafeOfflineFallback((v) => !v)}
            aria-pressed={safeOfflineFallback}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              safeOfflineFallback
                ? 'border-amber-300/70 bg-amber-400/20 text-amber-100'
                : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Safe Offline Fallback: {safeOfflineFallback ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleResetToPunjabBelt(true)}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white text-[#0B3B2C] px-3 py-1.5 text-xs font-semibold hover:bg-emerald-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Reset Demo</span>
          </button>

          <PWAInstallButton />
        </div>
      </header>

      {/* Main Stage or Mobile-Only Preview */}
      {desktopMode === 'mobile' ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-[390px] h-[780px] max-h-[calc(100vh-96px)] rounded-[42px] border-[8px] border-[#18181B] bg-[#18181B] shadow-[0_24px_64px_rgba(17,24,39,0.16)] overflow-hidden flex flex-col">
            <div className="h-5 bg-[#18181B] flex items-center justify-center shrink-0">
              <div className="w-20 h-2 rounded-full bg-[#27272A]" />
            </div>
            <div className="flex-1 min-h-0 rounded-[32px] bg-white overflow-hidden">
              <MobileAppShell
                state={state}
                activeTab={activeTab}
                onChangeTab={setActiveTab}
                selectedPin={selectedPin}
                onSelectPin={handleSelectPin}
                onUseCurrentGps={handleUseCurrentGps}
                isLocating={isLocating}
                gpsStatus={gpsStatus}
                onMapTap={handleMapTap}
                onResetToPunjabBelt={() => handleResetToPunjabBelt(false)}
                onTriggerPreset={handleTriggerPreset}
                onSubmitVoice={handleSubmitVoice}
                onVerifyPickup={handleVerifyPickup}
                onResetDemo={() => handleResetToPunjabBelt(true)}
                safeOfflineFallback={safeOfflineFallback}
                onToggleOfflineFallback={() => setSafeOfflineFallback((v) => !v)}
                isSubmitting={isSubmitting}
                errorMsg={errorMsg}
                insidePhoneFrame
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex gap-6 p-5 max-w-[1600px] w-full mx-auto">
          {/* Left: Sleek Matte-Black Phone Frame */}
          <div className="w-[390px] shrink-0 h-[calc(100vh-96px)] min-h-[640px] rounded-[42px] border-[8px] border-[#18181B] bg-[#18181B] shadow-[0_24px_64px_rgba(17,24,39,0.16)] overflow-hidden flex flex-col">
            <div className="h-5 bg-[#18181B] flex items-center justify-center shrink-0">
              <div className="w-20 h-2 rounded-full bg-[#27272A]" />
            </div>
            <div className="flex-1 min-h-0 rounded-[32px] bg-white overflow-hidden">
              <MobileAppShell
                state={state}
                activeTab={activeTab}
                onChangeTab={setActiveTab}
                selectedPin={selectedPin}
                onSelectPin={handleSelectPin}
                onUseCurrentGps={handleUseCurrentGps}
                isLocating={isLocating}
                gpsStatus={gpsStatus}
                onMapTap={handleMapTap}
                onResetToPunjabBelt={() => handleResetToPunjabBelt(false)}
                onTriggerPreset={handleTriggerPreset}
                onSubmitVoice={handleSubmitVoice}
                onVerifyPickup={handleVerifyPickup}
                onResetDemo={() => handleResetToPunjabBelt(true)}
                safeOfflineFallback={safeOfflineFallback}
                onToggleOfflineFallback={() => setSafeOfflineFallback((v) => !v)}
                isSubmitting={isSubmitting}
                errorMsg={errorMsg}
                insidePhoneFrame
              />
            </div>
          </div>

          {/* Right: Spacious Control Tower Grid */}
          <div className="flex-1 min-w-0 h-[calc(100vh-96px)] min-h-[640px]">
            <ControlTower
              state={state}
              onMapTap={handleMapTap}
              onResetToPunjab={() => void handleResetToPunjabBelt(false)}
            />
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
