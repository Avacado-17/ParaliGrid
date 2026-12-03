import React, { useState } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  Factory,
  MessageCircle,
  ShieldCheck,
  Truck,
  User,
} from 'lucide-react';
import type { SystemState } from '../shared/types';

type RoleKey = 'farmer' | 'driver' | 'buyer';

export const DealsTab: React.FC<{ state: SystemState }> = ({ state }) => {
  const [role, setRole] = useState<RoleKey>('farmer');
  const [copied, setCopied] = useState(false);

  const { activeCluster } = state;
  const activeCard = activeCluster.dispatchCards[role];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCard.message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const coalSavingsPct = activeCluster.winner
    ? activeCluster.winner.buyerCoalSavingsPct
    : 44;

  return (
    <div className="flex flex-col gap-3.5 px-3.5 pt-3 pb-4 bg-transparent min-h-full">
      {/* Role switcher pills */}
      <div
        role="tablist"
        aria-label="Dispatch Role Switcher"
        className="grid grid-cols-3 gap-1 rounded-xl border border-[#C5D3CA] bg-white p-1 shadow-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={role === 'farmer'}
          onClick={() => setRole('farmer')}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            role === 'farmer'
              ? 'bg-[#075E54] text-white'
              : 'text-[#5C645E] hover:text-[#111827] hover:bg-[#EAEFEA]/60'
          }`}
        >
          <User className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>Farmer</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={role === 'driver'}
          onClick={() => setRole('driver')}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            role === 'driver'
              ? 'bg-[#075E54] text-white'
              : 'text-[#5C645E] hover:text-[#111827] hover:bg-[#EAEFEA]/60'
          }`}
        >
          <Truck className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>Baler Driver</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={role === 'buyer'}
          onClick={() => setRole('buyer')}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            role === 'buyer'
              ? 'bg-[#075E54] text-white'
              : 'text-[#5C645E] hover:text-[#111827] hover:bg-[#EAEFEA]/60'
          }`}
        >
          <Factory className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>Factory Buyer</span>
        </button>
      </div>

      {/* Exact Roman Urdu WhatsApp dispatch card */}
      <section
        aria-label="Roman Urdu WhatsApp Dispatch Card"
        className="rounded-xl border border-[#C5D3CA] bg-white p-3.5 shadow-sm"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p
              className={`text-[11px] font-semibold ${
                activeCluster.unlocked ? 'text-[#047857]' : 'text-[#B45309]'
              }`}
            >
              {activeCluster.unlocked
                ? 'WhatsApp Dispatch Active'
                : 'Pending 25t Threshold Preview'}
            </p>
            <h2 className="mt-0.5 text-sm font-bold text-[#111827] leading-snug">
              {activeCard.recipientLabel}
            </h2>
            <p className="text-[11px] font-mono tabular-nums text-[#5C645E]">
              {activeCard.phoneLabel}
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy WhatsApp dispatch message"
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[#D5DDD3] bg-[#F7FAF7] px-2.5 py-1 text-xs font-semibold text-[#111827] hover:bg-[#EAEFEA] transition-colors cursor-pointer shrink-0"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.75} />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#5C645E]" strokeWidth={1.75} />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {/* Authentic WhatsApp Daylight Message Surface */}
        <div className="mt-3 rounded-xl border border-[#D5DDD3] bg-[#EFEAE2] p-2.5">
          <div className="rounded-lg border border-[#B8E6B0] bg-[#D9FDD3] px-3 py-2.5 text-[13px] leading-relaxed text-[#111827] shadow-2xs">
            <p>{activeCard.message}</p>
            <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] font-mono tabular-nums text-[#075E54]">
              <span>WhatsApp Dispatch</span>
              <CheckCheck className="w-3.5 h-3.5 text-[#075E54]" strokeWidth={1.75} />
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#374151]">
          {activeCard.highlights.map((item) => (
            <span
              key={item}
              className="rounded-md border border-[#D5DDD3] bg-[#F7FAF7] px-2 py-0.5 font-medium"
            >
              {item}
            </span>
          ))}
        </div>

        <div className="mt-3 pt-3 border-t border-[#D5DDD3]">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(activeCard.message)}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Send ${role} message via Real WhatsApp`}
            className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] active:scale-[0.99] transition-all whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span>Send via Real WhatsApp</span>
          </a>
        </div>

        {activeCluster.unlocked && activeCluster.reasoningSummary && (
          <div className="mt-3 rounded-lg border border-[#D5DDD3] border-l-[3px] border-l-[#10B981] bg-white p-3 text-xs leading-relaxed text-[#374151]">
            <p className="font-semibold text-[#047857]">Why This Dispatch Won</p>
            <p className="mt-1">{activeCluster.reasoningSummary}</p>
            {activeCluster.tradeOffNote && (
              <p className="mt-1 text-[11px] text-[#5C645E]">{activeCluster.tradeOffNote}</p>
            )}
          </div>
        )}
      </section>

      {/* Deal Economics Summary */}
      <section
        aria-label="Deal Economics Summary"
        className="rounded-xl border border-[#C5D3CA] bg-white p-3.5 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-[#111827]">Deal Economics Summary</h3>
          <span className="inline-flex items-center gap-1 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.75} />
            <span>Zero-Burn Verified</span>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg bg-[#ECFDF5] p-2.5 border border-[#059669]/35">
            <p className="text-[11px] font-medium text-[#047857]">Farmer Cost</p>
            <p className="mt-0.5 text-base font-bold text-[#047857] font-mono tabular-nums">
              PKR {activeCluster.farmerCostPkr.toLocaleString()}
            </p>
            <p className="text-[10px] text-[#059669]">100% buyer subsidized</p>
          </div>

          <div className="rounded-lg bg-[#F7FAF7] p-2.5 border border-[#D5DDD3]">
            <p className="text-[11px] font-medium text-[#5C645E]">Burning Fine Avoided</p>
            <p className="mt-0.5 text-base font-bold text-[#D97706] font-mono tabular-nums">
              PKR 15,000/ac
            </p>
            <p className="text-[10px] text-[#5C645E] font-mono tabular-nums">
              PKR {activeCluster.burningFineAvoidedPkr.toLocaleString()} total
            </p>
          </div>

          <div className="rounded-lg bg-[#F7FAF7] p-2.5 border border-[#D5DDD3]">
            <p className="text-[11px] font-medium text-[#5C645E]">Buyer Coal Savings</p>
            <p className="mt-0.5 text-base font-bold text-[#111827] font-mono tabular-nums">
              {coalSavingsPct}%
            </p>
            <p className="text-[10px] text-[#5C645E]">vs imported steam coal</p>
          </div>

          <div className="rounded-lg bg-[#F7FAF7] p-2.5 border border-[#D5DDD3]">
            <p className="text-[11px] font-medium text-[#5C645E]">CO2 Prevented</p>
            <p className="mt-0.5 text-base font-bold text-[#047857] font-mono tabular-nums">
              {activeCluster.co2PreventedTonnes.toFixed(1)}t
            </p>
            <p className="text-[10px] text-[#5C645E] font-mono tabular-nums">
              from {activeCluster.totalTonnes.toFixed(1)}t straw
            </p>
          </div>
        </div>

        {/* Farmer Cost Before vs After visual comparison bar */}
        <div
          aria-label="Farmer Cost Before vs After Comparison"
          className="mt-3 rounded-lg border border-[#D5DDD3] bg-[#F7FAF7] p-3"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h4 className="text-xs font-semibold text-[#111827]">Farmer Cost Before vs After</h4>
            <span className="text-[11px] font-mono font-semibold text-[#047857] tabular-nums">
              {activeCluster.winner
                ? `+PKR ${activeCluster.winner.netSurplusPkr.toLocaleString()} net`
                : 'Zero-outlay model'}
            </span>
          </div>

          <div className="space-y-2.5 text-[11px]">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[#374151] font-medium">Burning Risk</span>
                <span className="font-mono font-semibold text-[#DC2626] tabular-nums">
                  -PKR 15,000/acre fine
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EAEFEA] overflow-hidden">
                <div className="h-full w-full rounded-full bg-[#DC2626]" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[#374151] font-medium">Manual Removal</span>
                <span className="font-mono font-semibold text-[#D97706] tabular-nums">
                  -PKR 4,586/acre
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EAEFEA] overflow-hidden">
                <div className="h-full w-[31%] rounded-full bg-[#D97706]" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[#047857] font-semibold">ParaliGrid Dispatch</span>
                <span className="font-mono font-semibold text-[#047857] tabular-nums">
                  PKR 0 cost
                </span>
              </div>
              <div className="h-5 w-full rounded-md border border-[#059669]/35 bg-[#ECFDF5] overflow-hidden flex items-center">
                <div className="h-full w-1.5 bg-[#059669] shrink-0" />
                <span className="pl-2 text-[10px] font-mono font-medium text-[#047857] leading-none truncate tabular-nums">
                  {activeCluster.winner
                    ? `PKR 0 cost · +PKR ${activeCluster.winner.netSurplusPkr.toLocaleString()} bio-coal surplus`
                    : 'PKR 0 cost · +net bio-coal feedstock surplus'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
