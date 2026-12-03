import React from 'react';
import { Briefcase, Map as MapIcon, Mic, RotateCcw, ShieldAlert } from 'lucide-react';
import type { SystemState, VillagePin } from '../shared/types';
import { VoiceTab } from './VoiceTab';
import { ParaliMap } from './ParaliMap';
import { DealsTab } from './DealsTab';
import { PWAInstallButton } from './PWAStatus';

export type MobileTabKey = 'voice' | 'map' | 'deals';

interface MobileAppShellProps {
  state: SystemState;
  activeTab: MobileTabKey;
  onChangeTab: (tab: MobileTabKey) => void;
  selectedPin: VillagePin;
  onSelectPin: (pin: VillagePin) => void;
  onUseCurrentGps: () => void;
  isLocating: boolean;
  gpsStatus: string | null;
  onMapTap: (lat: number, lng: number) => void;
  onResetToPunjabBelt: () => void;
  onTriggerPreset: (presetKey: 'muridke4' | 'ksk5') => Promise<void>;
  onSubmitVoice: (payload: {
    audioBlob?: Blob;
    audioBase64?: string;
    mimeType?: string;
    textHint?: string;
  }) => Promise<void>;
  onResetDemo: () => Promise<void>;
  safeOfflineFallback: boolean;
  onToggleOfflineFallback: () => void;
  isSubmitting: boolean;
  errorMsg: string | null;
  insidePhoneFrame?: boolean;
}

export const MobileAppShell: React.FC<MobileAppShellProps> = ({
  state,
  activeTab,
  onChangeTab,
  selectedPin,
  onSelectPin,
  onUseCurrentGps,
  isLocating,
  gpsStatus,
  onMapTap,
  onResetToPunjabBelt,
  onTriggerPreset,
  onSubmitVoice,
  onResetDemo,
  safeOfflineFallback,
  onToggleOfflineFallback,
  isSubmitting,
  errorMsg,
  insidePhoneFrame = false,
}) => {
  return (
    <div
      className={`flex flex-col mineral-sage-canvas text-[#111827] overflow-x-hidden ${
        insidePhoneFrame ? 'h-full w-full' : 'h-[100dvh] w-full'
      }`}
    >
      {/* Authentic WhatsApp Dark Teal App Top Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#064E46] bg-[#075E54] px-3.5 text-white">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/icon.svg"
            alt="ParaliGrid logo"
            className="w-6 h-6 rounded-md shrink-0 ring-1 ring-white/20"
            referrerPolicy="no-referrer"
          />
          <span className="font-display text-sm font-bold tracking-tight text-white whitespace-nowrap truncate">
            ParaliGrid
          </span>
          <span className="hidden xs:inline-block text-[10px] font-mono text-emerald-100/85 truncate">
            Kissan-to-Kiln
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!insidePhoneFrame && <PWAInstallButton compact />}
          {!insidePhoneFrame && (
            <>
              <button
                type="button"
                onClick={onToggleOfflineFallback}
                aria-label="Toggle Safe Offline Fallback"
                aria-pressed={safeOfflineFallback}
                title="Safe Offline Fallback"
                className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                  safeOfflineFallback
                    ? 'border-amber-300/70 bg-amber-400/20 text-amber-100'
                    : 'border-white/25 bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{safeOfflineFallback ? 'Fallback' : 'Live AI'}</span>
              </button>
              <button
                type="button"
                onClick={onResetDemo}
                aria-label="Reset Demo"
                title="Reset Demo"
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-white/25 bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Subtle Production Channel Bar at Top of Phone Simulator */}
      <div className="shrink-0 border-b border-[#054039] bg-[#064E46] px-1.5 py-0.5 text-center text-[8.5px] leading-[14px] tracking-[-0.015em] font-medium text-emerald-100/95 whitespace-nowrap">
        Production Channel: WhatsApp Cloud API Webhook + PK SMS Fallback (3-Party Live View)
      </div>

      {/* Main Content Area */}
      <main
        className={`flex-1 min-h-0 ${
          activeTab === 'map' ? 'overflow-hidden flex flex-col' : 'overflow-y-auto'
        }`}
      >
        {activeTab === 'voice' && (
          <VoiceTab
            state={state}
            selectedPin={selectedPin}
            onSelectPin={onSelectPin}
            onUseCurrentGps={onUseCurrentGps}
            isLocating={isLocating}
            gpsStatus={gpsStatus}
            onResetToPunjabBelt={onResetToPunjabBelt}
            onTriggerPreset={onTriggerPreset}
            onSubmitVoice={onSubmitVoice}
            isSubmitting={isSubmitting}
            errorMsg={errorMsg}
            safeOfflineFallback={safeOfflineFallback}
          />
        )}

        {activeTab === 'map' && (
          <div className="flex-1 w-full h-full">
            <ParaliMap
              state={state}
              isVisible={activeTab === 'map'}
              testId={insidePhoneFrame ? 'map-canvas-phone' : 'map-canvas-mobile'}
              compactLegend
              onMapTap={onMapTap}
              onResetToPunjab={onResetToPunjabBelt}
            />
          </div>
        )}

        {activeTab === 'deals' && <DealsTab state={state} />}
      </main>

      {/* Pure White Sticky 3-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Primary Mobile Navigation"
        className="sticky bottom-0 z-40 grid h-14 shrink-0 grid-cols-3 border-t border-[#C5D3CA] bg-white"
      >
        <button
          type="button"
          onClick={() => onChangeTab('voice')}
          aria-label="Voice Tab"
          aria-current={activeTab === 'voice' ? 'page' : undefined}
          className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
            activeTab === 'voice'
              ? 'text-[#075E54] font-semibold'
              : 'text-[#6B7280] hover:text-[#111827]'
          }`}
        >
          <Mic className="w-[18px] h-[18px]" strokeWidth={1.75} />
          <span className="text-[11px] tracking-tight">Voice</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('map')}
          aria-label="Map Tab"
          aria-current={activeTab === 'map' ? 'page' : undefined}
          className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
            activeTab === 'map'
              ? 'text-[#075E54] font-semibold'
              : 'text-[#6B7280] hover:text-[#111827]'
          }`}
        >
          <MapIcon className="w-[18px] h-[18px]" strokeWidth={1.75} />
          <span className="text-[11px] tracking-tight">Map</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('deals')}
          aria-label="Deals Tab"
          aria-current={activeTab === 'deals' ? 'page' : undefined}
          className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
            activeTab === 'deals'
              ? 'text-[#075E54] font-semibold'
              : 'text-[#6B7280] hover:text-[#111827]'
          }`}
        >
          <Briefcase className="w-[18px] h-[18px]" strokeWidth={1.75} />
          <span className="text-[11px] tracking-tight">Deals</span>
        </button>
      </nav>
    </div>
  );
};
