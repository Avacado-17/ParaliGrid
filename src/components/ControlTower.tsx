import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  Scale,
  XCircle,
} from 'lucide-react';
import type { SystemState } from '../shared/types';
import { ParaliMap } from './ParaliMap';

interface ControlTowerProps {
  state: SystemState;
  onMapTap?: (lat: number, lng: number) => void;
  onResetToPunjab?: () => void;
}

interface TimelineStage {
  stepNumber: number;
  title: string;
  badge: string;
  badgeVariant: 'intake' | 'geo' | 'settlement';
  status: 'completed' | 'running' | 'waiting' | 'rejected_filter' | 'dispatched';
  timestamp?: string;
  durationLabel?: string;
  summary: string;
  isSilicaAlert?: boolean;
}

export const ControlTower: React.FC<ControlTowerProps> = ({
  state,
  onMapTap,
  onResetToPunjab,
}) => {
  const [bottomPanel, setBottomPanel] = useState<'split' | 'trace' | 'ledger'>('split');
  const { activeCluster } = state;

  const timelineSteps = useMemo<TimelineStage[]>(() => {
    const byId = new Map(activeCluster.agentTrace.map((s) => [s.id, s]));
    const intake = byId.get('trace-intake');
    const cluster = byId.get('trace-cluster');
    const threshold = byId.get('trace-threshold');
    const spec = byId.get('trace-spec');
    const econ = byId.get('trace-econ');
    const dispatch = byId.get('trace-dispatch');

    const intakeBadge = intake?.modelBadge || 'gemini-3.5-flash-lite';
    const intakeSummary =
      intake?.summary ||
      `${state.farms.length} seed farms queued (${activeCluster.totalTonnes.toFixed(1)}t)`;

    const clusterStatus =
      threshold?.status === 'running' || cluster?.status === 'running'
        ? 'running'
        : activeCluster.unlocked
          ? 'completed'
          : 'waiting';

    const clusterSummary = activeCluster.unlocked
      ? `${activeCluster.clusteredFarmIds.length} farms within ${activeCluster.radiusKm} km · ${activeCluster.totalTonnes.toFixed(1)}t / ${activeCluster.thresholdTonnes}t threshold met.`
      : `${state.farms.length} farms within ${activeCluster.radiusKm} km · ${activeCluster.totalTonnes.toFixed(1)}t / ${activeCluster.thresholdTonnes}t (${activeCluster.tonnesNeeded.toFixed(1)}t needed).`;

    const specSummary =
      spec?.detail && spec.detail.toLowerCase().includes('silica')
        ? spec.detail
        : 'BUY-3 Brick Kiln skipped: high-silica raw rice straw violates kiln spec (2 eligible).';

    const winner = activeCluster.winner;
    const dispatchStatus =
      dispatch?.status === 'running' || econ?.status === 'running'
        ? 'running'
        : activeCluster.unlocked
          ? 'dispatched'
          : 'waiting';

    const dispatchBadge =
      activeCluster.dispatchModelUsed ||
      dispatch?.modelBadge ||
      'gemini-4-hydrogen';

    const dispatchSummary =
      activeCluster.unlocked && winner
        ? `${winner.operatorId} → ${winner.buyerName} · +PKR ${winner.netSurplusPkr.toLocaleString()} net · ETA ~${winner.etaMinutes}m.`
        : dispatch?.summary ||
          'Awaiting 25.0t minimum batch to dispatch baler & notify buyer.';

    const verify = byId.get('trace-verify');

    const steps: TimelineStage[] = [
      {
        stepNumber: 1,
        title: 'Field Voice Intake',
        badge: intakeBadge,
        badgeVariant: 'intake',
        status: intake?.status || 'completed',
        timestamp: intake?.timestamp,
        durationLabel:
          intake?.status === 'running'
            ? 'live'
            : intake?.durationMs
              ? `${intake.durationMs}ms`
              : undefined,
        summary: intakeSummary,
      },
      {
        stepNumber: 2,
        title: 'Spatial Clustering & 25t Gate',
        badge: 'geo-tool',
        badgeVariant: 'geo',
        status: clusterStatus,
        timestamp: threshold?.timestamp || cluster?.timestamp,
        durationLabel:
          clusterStatus === 'running'
            ? 'live'
            : threshold?.durationMs
              ? `${threshold.durationMs}ms`
              : undefined,
        summary: clusterSummary,
      },
      {
        stepNumber: 3,
        title: 'Silica & Kiln Eligibility Check',
        badge: 'geo-tool',
        badgeVariant: 'geo',
        status: spec?.status || 'rejected_filter',
        timestamp: spec?.timestamp,
        durationLabel: spec?.durationMs ? `${spec.durationMs}ms` : undefined,
        summary: specSummary,
        isSilicaAlert: true,
      },
      {
        stepNumber: 4,
        title: 'Autonomous Dispatch & WhatsApp',
        badge: dispatchBadge,
        badgeVariant: 'settlement',
        status: dispatchStatus,
        timestamp: dispatch?.timestamp || econ?.timestamp,
        durationLabel:
          dispatchStatus === 'running'
            ? 'live'
            : dispatch?.durationMs
              ? `${dispatch.durationMs}ms`
              : undefined,
        summary: dispatchSummary,
      },
    ];

    if (activeCluster.verification || verify) {
      steps.push({
        stepNumber: 5,
        title: 'Weighbridge & Field Verified',
        badge: verify?.modelBadge || 'field-verify',
        badgeVariant: 'settlement',
        status: 'completed',
        timestamp: verify?.timestamp || activeCluster.verification?.verifiedAt,
        durationLabel: verify?.durationMs ? `${verify.durationMs}ms` : 'settled',
        summary:
          verify?.summary ||
          `Weighbridge & Field Verified -> Micro-Payouts Settled (${activeCluster.totalTonnes.toFixed(1)}t)`,
      });
    }

    return steps;
  }, [activeCluster, state.farms.length]);

  const fuelSavingsPct = activeCluster.winner
    ? activeCluster.winner.buyerCoalSavingsPct
    : 44;

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      {/* Top KPI summary strip */}
      <div className="grid grid-cols-4 gap-2.5 shrink-0">
        <div className="rounded-xl border border-[#C5D3CA] bg-white px-3.5 py-2.5 shadow-sm">
          <p className="text-[11px] font-medium text-[#5C645E]">Cluster Volume</p>
          <p className="mt-0.5 text-lg font-bold text-[#111827] font-mono tabular-nums">
            {activeCluster.totalTonnes.toFixed(1)}t{' '}
            <span className="text-xs font-normal text-[#5C645E]">
              / {activeCluster.thresholdTonnes}t
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-[#C5D3CA] bg-white px-3.5 py-2.5 shadow-sm">
          <p className="text-[11px] font-medium text-[#5C645E]">Dispatch Status</p>
          <p
            className={`mt-0.5 text-lg font-bold ${
              activeCluster.verification
                ? 'text-[#064E3B]'
                : activeCluster.unlocked
                  ? 'text-[#059669]'
                  : 'text-[#D97706]'
            }`}
          >
            {activeCluster.verification
              ? 'Verified & Settled'
              : activeCluster.unlocked
                ? 'Dispatched'
                : 'Queued'}
          </p>
        </div>

        <div className="rounded-xl border border-[#C5D3CA] bg-white px-3.5 py-2.5 shadow-sm">
          <p className="text-[11px] font-medium text-[#5C645E]">Net Deal Surplus</p>
          <p className="mt-0.5 text-lg font-bold text-[#111827] font-mono tabular-nums">
            {activeCluster.winner
              ? `PKR ${activeCluster.winner.netSurplusPkr.toLocaleString()}`
              : 'Standby'}
          </p>
        </div>

        <div className="rounded-xl border border-[#C5D3CA] bg-white px-3.5 py-2.5 shadow-sm">
          <p className="text-[11px] font-medium text-[#5C645E]">Fines &amp; CO2 Avoided</p>
          <p className="mt-0.5 text-lg font-bold text-[#047857] font-mono tabular-nums">
            PKR {(activeCluster.burningFineAvoidedPkr / 1000).toFixed(0)}k ·{' '}
            {activeCluster.co2PreventedTonnes.toFixed(1)}t
          </p>
        </div>
      </div>

      {/* Live Map Viewport */}
      <section
        aria-label="Control Tower Live Map"
        className="relative h-[38%] min-h-[220px] rounded-xl border border-[#C5D3CA] bg-white shadow-sm overflow-hidden shrink-0"
      >
        <ParaliMap
          state={state}
          isVisible
          testId="map-canvas-tower"
          onMapTap={onMapTap}
          onResetToPunjab={onResetToPunjab}
        />
      </section>

      {/* Bottom Panels Header / View Switcher */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <h2 className="font-display text-sm font-bold text-[#111827]">
          Agent Trace &amp; Deal Economics
        </h2>
        <div className="inline-flex items-center gap-1 rounded-lg border border-[#C5D3CA] bg-white p-0.5 shadow-xs">
          <button
            type="button"
            onClick={() => setBottomPanel('split')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              bottomPanel === 'split'
                ? 'bg-[#0B3B2C] text-white font-semibold'
                : 'text-[#5C645E] hover:text-[#111827]'
            }`}
          >
            Split View
          </button>
          <button
            type="button"
            onClick={() => setBottomPanel('trace')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              bottomPanel === 'trace'
                ? 'bg-[#0B3B2C] text-white font-semibold'
                : 'text-[#5C645E] hover:text-[#111827]'
            }`}
          >
            Agent Trace
          </button>
          <button
            type="button"
            onClick={() => setBottomPanel('ledger')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              bottomPanel === 'ledger'
                ? 'bg-[#0B3B2C] text-white font-semibold'
                : 'text-[#5C645E] hover:text-[#111827]'
            }`}
          >
            Economics Ledger
          </button>
        </div>
      </div>

      {/* Bottom Split: 4-Step Agent Trace + Deal Economics Ledger */}
      <div
        className={`flex-1 min-h-0 grid gap-3.5 ${
          bottomPanel === 'split' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {(bottomPanel === 'split' || bottomPanel === 'trace') && (
          <section
            aria-label="Autonomous Agent Trace"
            className="flex flex-col rounded-xl border border-[#C5D3CA] bg-white shadow-sm overflow-hidden min-h-0"
          >
            <div className="flex items-center justify-between border-b border-[#C5D3CA] px-4 py-2.5 shrink-0">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-[#111827]">
                <Cpu className="w-4 h-4 text-[#0B3B2C]" strokeWidth={1.75} />
                <span>Autonomous Agent Trace</span>
              </span>
              <span className="rounded-md border border-[#D5DDD3] bg-[#F7FAF7] px-2 py-0.5 text-[10px] font-mono text-[#5C645E]">
                {state.lastParserMode}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto px-3.5 py-2.5">
              {state.fallbackNotice && (
                <div className="mb-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1 text-[10.5px] font-medium text-[#B45309] leading-snug">
                  {state.fallbackNotice}
                </div>
              )}

              {/* Minimal Vertical 4-Step Timeline */}
              <ol className="relative space-y-2">
                {timelineSteps.map((step, index) => {
                  const isLast = index === timelineSteps.length - 1;
                  const isRunning = step.status === 'running';
                  const isDone =
                    step.status === 'completed' || step.status === 'dispatched';

                  return (
                    <li key={step.stepNumber} className="relative flex gap-2.5">
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[11px] top-6 bottom-[-10px] w-px bg-[#D5DDD3]"
                        />
                      )}

                      <div
                        className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-mono font-semibold tabular-nums ${
                          isRunning
                            ? 'border-[#059669] bg-[#059669] text-white'
                            : step.badgeVariant === 'intake'
                              ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]'
                              : step.badgeVariant === 'geo'
                                ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                                : isDone
                                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                                  : 'border-[#D5DDD3] bg-[#F7FAF7] text-[#5C645E]'
                        }`}
                      >
                        {isRunning ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                        ) : (
                          step.stepNumber
                        )}
                      </div>

                      <div
                        className={`min-w-0 flex-1 pb-1 ${
                          step.isSilicaAlert
                            ? 'rounded-lg border border-[#FDE68A] bg-[#FFFBEB]/70 px-2.5 py-2'
                            : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <p className="text-xs font-semibold text-[#111827] truncate">
                              {step.title}
                            </p>
                            <span
                              className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none whitespace-nowrap ${
                                step.badgeVariant === 'intake'
                                  ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]'
                                  : step.badgeVariant === 'geo'
                                    ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                                    : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                              }`}
                            >
                              {step.badge}
                            </span>
                          </div>

                          {(step.timestamp || step.durationLabel) && (
                            <span className="text-[10px] font-mono text-[#6B7280] tabular-nums shrink-0">
                              {step.timestamp ? `${step.timestamp}` : ''}
                              {step.timestamp && step.durationLabel ? ' · ' : ''}
                              {step.durationLabel || ''}
                            </span>
                          )}
                        </div>

                        <p
                          className={`mt-1 text-[11px] leading-snug line-clamp-2 ${
                            step.isSilicaAlert ? 'text-[#B45309] font-medium' : 'text-[#4B5563]'
                          }`}
                        >
                          {step.summary}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {activeCluster.unlocked && activeCluster.reasoningSummary && (
                <div className="mt-3 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/60 p-2.5 text-[11px] text-[#374151]">
                  <p className="font-semibold text-[#047857]">
                    Arbitrage Decision ({activeCluster.dispatchModelUsed || 'gemini-4-hydrogen'})
                  </p>
                  <p className="mt-0.5 leading-relaxed">{activeCluster.reasoningSummary}</p>
                </div>
              )}
            </div>
          </section>
        )}

        {(bottomPanel === 'split' || bottomPanel === 'ledger') && (
          <section
            aria-label="Deal Economics Ledger"
            className="flex flex-col rounded-xl border border-[#C5D3CA] bg-white shadow-sm overflow-hidden min-h-0"
          >
            <div className="flex items-center justify-between border-b border-[#C5D3CA] px-4 py-2.5 shrink-0">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-[#111827]">
                <Scale className="w-4 h-4 text-[#0B3B2C]" strokeWidth={1.75} />
                <span>Deal Economics Ledger</span>
              </span>
              <span className="text-[11px] font-mono text-[#5C645E] tabular-nums">
                {activeCluster.totalTonnes.toFixed(1)}t basis
              </span>
            </div>

            {/* Top Hero Banner: Rich Deep Forest #0B3B2C Highlight */}
            <div className="grid grid-cols-3 divide-x divide-white/15 bg-[#0B3B2C] text-white shrink-0">
              <div className="px-3.5 py-2.5">
                <p className="text-[10px] font-medium text-emerald-200/85">Farmer Fee</p>
                <p className="mt-0.5 text-sm font-bold text-[#34D399] font-mono tabular-nums">
                  PKR {activeCluster.farmerCostPkr.toLocaleString()}
                </p>
              </div>
              <div className="px-3.5 py-2.5">
                <p className="text-[10px] font-medium text-emerald-200/85">Fine Avoided</p>
                <p className="mt-0.5 text-sm font-bold text-[#FCD34D] font-mono tabular-nums">
                  PKR {activeCluster.burningFineAvoidedPkr.toLocaleString()}
                </p>
              </div>
              <div className="px-3.5 py-2.5">
                <p className="text-[10px] font-medium text-emerald-200/85">Fuel Savings</p>
                <p className="mt-0.5 text-sm font-bold text-white font-mono tabular-nums">
                  {fuelSavingsPct}%
                </p>
              </div>
            </div>

            {/* Clean 3-Bar Horizontal Comparison: Crimson / Amber / Emerald */}
            <div className="shrink-0 border-b border-[#D5DDD3] px-4 py-2 space-y-1 text-[10.5px]">
              <div className="grid grid-cols-[104px_1fr_104px] items-center gap-2.5">
                <span className="text-[#4B5563] font-medium truncate">Burning Risk</span>
                <div className="h-1.5 rounded-full bg-[#EAEFEA] overflow-hidden">
                  <div className="h-full w-full rounded-full bg-[#DC2626]" />
                </div>
                <span className="text-right font-mono font-semibold text-[#DC2626] tabular-nums whitespace-nowrap">
                  -PKR 15,000/ac
                </span>
              </div>
              <div className="grid grid-cols-[104px_1fr_104px] items-center gap-2.5">
                <span className="text-[#4B5563] font-medium truncate">Manual Clearing</span>
                <div className="h-1.5 rounded-full bg-[#EAEFEA] overflow-hidden">
                  <div className="h-full w-[31%] rounded-full bg-[#D97706]" />
                </div>
                <span className="text-right font-mono font-semibold text-[#D97706] tabular-nums whitespace-nowrap">
                  -PKR 4,586/ac
                </span>
              </div>
              <div className="grid grid-cols-[104px_1fr_104px] items-center gap-2.5">
                <span className="text-[#047857] font-semibold truncate">ParaliGrid</span>
                <div className="h-2 rounded-full border border-[#059669]/40 bg-[#ECFDF5] overflow-hidden flex items-center">
                  <div className="h-full w-2.5 rounded-full bg-[#059669] shrink-0" />
                </div>
                <span className="text-right font-mono font-semibold text-[#059669] tabular-nums whitespace-nowrap">
                  PKR 0 (+surplus)
                </span>
              </div>
            </div>

            {/* Compact Net-Surplus Breakdown Table */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="sticky top-0 bg-[#F7FAF7] text-[10px] text-[#5C645E] border-b border-[#D5DDD3]">
                  <tr>
                    <th className="py-2 pl-4 pr-1.5 font-semibold">Pair</th>
                    <th className="py-2 px-1.5 font-semibold text-right">Dist</th>
                    <th className="py-2 px-1.5 font-semibold text-right">Rev</th>
                    <th className="py-2 px-1.5 font-semibold text-right">Bale</th>
                    <th className="py-2 px-1.5 font-semibold text-right">Haul</th>
                    <th className="py-2 pl-1.5 pr-4 font-semibold text-right">Net Surplus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D5DDD3]">
                  {activeCluster.evaluations.map((ev) => (
                    <tr
                      key={ev.pairId}
                      className={
                        ev.isWinner
                          ? 'bg-[#ECFDF5] text-[#111827]'
                          : ev.eligible
                            ? 'text-[#1F2937] hover:bg-[#F7FAF7]'
                            : 'text-[#6B7280] bg-[#FAFAFA]'
                      }
                    >
                      <td className="py-2 pl-4 pr-1.5">
                        <div className="font-semibold leading-tight flex items-center gap-1.5 whitespace-nowrap">
                          {ev.isWinner && (
                            <CheckCircle2
                              className="w-3.5 h-3.5 text-[#059669] shrink-0"
                              strokeWidth={1.75}
                            />
                          )}
                          {!ev.eligible && (
                            <XCircle
                              className="w-3.5 h-3.5 text-[#DC2626] shrink-0"
                              strokeWidth={1.75}
                            />
                          )}
                          <span className="font-mono text-[10.5px]">
                            {ev.operatorId} → {ev.buyerId}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#5C645E] truncate max-w-[148px]">
                          {ev.eligible ? ev.buyerName : ev.rejectionReason}
                        </div>
                      </td>
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {ev.totalDistKm.toFixed(1)}k
                      </td>
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {(ev.revenuePkr / 1000).toFixed(0)}k
                      </td>
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {(ev.balingCostPkr / 1000).toFixed(0)}k
                      </td>
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {(ev.transportCostPkr / 1000).toFixed(1)}k
                      </td>
                      <td className="py-2 pl-1.5 pr-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {ev.eligible ? (
                          <span className={ev.isWinner ? 'text-[#047857]' : 'text-[#111827]'}>
                            PKR {ev.netSurplusPkr.toLocaleString()}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#DC2626]">
                            <AlertTriangle className="w-3 h-3" strokeWidth={1.75} />
                            Rejected
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
