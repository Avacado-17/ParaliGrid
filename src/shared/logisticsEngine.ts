import type {
  AgentTraceStep,
  Buyer,
  ClusterResult,
  DealPairEvaluation,
  DispatchCards,
  FarmRequest,
  FieldVerificationReceipt,
  FireHotspot,
  Operator,
  SystemState,
} from './types';

export const TONNES_PER_ACRE = 1.6;
export const CLUSTER_RADIUS_KM = 8.0;
export const CLUSTER_THRESHOLD_TONNES = 25.0;
export const DISTANCE_RATE_PKR_PER_KM = 650;
export const HANDLING_PREMIUM_PKR_PER_TONNE = 300;
export const BURNING_FINE_PER_ACRE_PKR = 15000;
export const FARMER_REBATE_PER_ACRE_PKR = 1500;
export const CO2_TONNES_PER_TONNE_STRAW = 1.46;
export const MURIDKE_ANCHOR = { lat: 31.8005, lng: 74.2580 };
export const RELOCATE_DISTANCE_THRESHOLD_KM = 10.0;

export function roundTo(value: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return roundTo(R * c, 2);
}

export function acresToTonnes(acres: number): number {
  return roundTo(acres * TONNES_PER_ACRE, 2);
}

export function formatTraceTimestamp(date: Date = new Date()): string {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function orderPolygonPoints<T extends { lat: number; lng: number }>(points: T[]): T[] {
  if (points.length <= 2) return [...points];
  const centerLat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const centerLng = points.reduce((sum, p) => sum + p.lng, 0) / points.length;
  return [...points].sort((a, b) => {
    const angleA = Math.atan2(a.lat - centerLat, a.lng - centerLng);
    const angleB = Math.atan2(b.lat - centerLat, b.lng - centerLng);
    return angleA - angleB;
  });
}

export function offsetLatLng(
  lat: number,
  lng: number,
  distanceKm: number,
  bearingDeg: number
): { lat: number; lng: number } {
  const R = 6371;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const dR = distanceKm / R;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng)
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
      Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: roundTo((lat2 * 180) / Math.PI, 5),
    lng: roundTo((lng2 * 180) / Math.PI, 5),
  };
}

export function shouldRelocateForPin(
  lat: number,
  lng: number,
  source: 'gps' | 'map' | 'preset-pin'
): boolean {
  if (source === 'gps') return true;
  return haversineKm(lat, lng, MURIDKE_ANCHOR.lat, MURIDKE_ANCHOR.lng) > RELOCATE_DISTANCE_THRESHOLD_KM;
}

export function buildRelocatedEntities(
  targetLat: number,
  targetLng: number,
  zoneLabel: string,
  baseFarms: FarmRequest[],
  baseOperators: Operator[],
  baseBuyers: Buyer[]
): {
  farms: FarmRequest[];
  operators: Operator[];
  buyers: Buyer[];
} {
  const farmOffsets = [
    { distanceKm: 3.4, bearingDeg: 42, suffix: 'NE Sector' },
    { distanceKm: 4.6, bearingDeg: 162, suffix: 'South Link' },
    { distanceKm: 3.9, bearingDeg: 280, suffix: 'West Chak' },
  ];

  const shortZone = zoneLabel.split('(')[0].trim() || 'Local Zone';

  const farms = baseFarms.slice(0, 3).map((farm, idx) => {
    const spec = farmOffsets[idx] ?? farmOffsets[0];
    const coords = offsetLatLng(targetLat, targetLng, spec.distanceKm, spec.bearingDeg);
    return {
      ...farm,
      lat: coords.lat,
      lng: coords.lng,
      village: `${shortZone} · ${spec.suffix}`,
      status: 'waiting' as const,
    };
  });

  const opCoords = offsetLatLng(targetLat, targetLng, 4.2, 110);
  const operators = baseOperators.map((op, idx) =>
    idx === 0
      ? {
          ...op,
          lat: opCoords.lat,
          lng: opCoords.lng,
        }
      : { ...op }
  );

  const buyerCoords = offsetLatLng(targetLat, targetLng, 5.3, 218);
  const buyers = baseBuyers.map((buyer, idx) =>
    idx === 0
      ? {
          ...buyer,
          name: `${shortZone} Bio-Coal Hub`,
          lat: buyerCoords.lat,
          lng: buyerCoords.lng,
          gateLabel: `Gate 1, ${shortZone} Industrial Rd`,
        }
      : { ...buyer }
  );

  return { farms, operators, buyers };
}

function buildPendingDispatchCards(totalAcres: number, totalTonnes: number, tonnesNeeded: number): DispatchCards {
  return {
    farmer: {
      recipientLabel: 'Waiting Cluster Queue',
      phoneLabel: 'Broadcast SMS / WhatsApp',
      message: `Salam Kissan Bhai! Aap ki darkhwast shamil ho gayi hai. Abhi cluster mein ${totalAcres} acres (${totalTonnes.toFixed(1)}t) jama hain. 25.0t pickup ke liye sirf ${tonnesNeeded.toFixed(1)}t mazeed darkaar hain — parali mat jalayein, muft baler jald rawana hoga.`,
      highlights: [
        `Queue: ${totalTonnes.toFixed(1)}t / 25.0t`,
        `Farmer Cost: PKR 0`,
        `Fine Avoided: PKR ${(totalAcres * BURNING_FINE_PER_ACRE_PKR).toLocaleString()}`,
      ],
    },
    driver: {
      recipientLabel: 'Standby Fleet Dispatch',
      phoneLabel: 'Operators Monitoring',
      message: `ParaliGrid Standby Alert: Muridke-KSK zone mein ${totalTonnes.toFixed(1)}t straw queue mein hai. 25.0t target poora hotay hi automatic flatbed dispatch aur gate token jari hoga.`,
      highlights: [
        'Status: Threshold Standby',
        `Radius: ${CLUSTER_RADIUS_KM} km zone`,
        `Remaining: ${tonnesNeeded.toFixed(1)}t`,
      ],
    },
    buyer: {
      recipientLabel: 'Industrial Intake Desk',
      phoneLabel: 'Raw Straw Supply Watch',
      message: `KSK / Ravi Bio-Intake Notice: ${totalTonnes.toFixed(1)}t paddy straw cluster jama ho raha hai. 25.0t mukammal hotay hi quality-checked square bales gate par bheje jayenge.`,
      highlights: [
        `Accumulated: ${totalTonnes.toFixed(1)}t`,
        'Raw Straw Eligible',
        'Zero-burn certified',
      ],
    },
  };
}

function buildMatchedDispatchCards(
  farms: FarmRequest[],
  totalAcres: number,
  totalTonnes: number,
  winner: DealPairEvaluation,
  operator: Operator,
  buyer: Buyer,
  burningFineAvoidedPkr: number,
  co2PreventedTonnes: number
): DispatchCards {
  const leadFarm = farms[farms.length - 1];
  const villageList = Array.from(new Set(farms.map((f) => f.village))).join(', ');
  const minSowingDays = Math.min(...farms.map((f) => f.daysToSowing));

  return {
    farmer: {
      recipientLabel: `${leadFarm.farmerName} + ${Math.max(0, farms.length - 1)} Neighbor Farms`,
      phoneLabel: 'WhatsApp Kissan Alert',
      message: `Mubarak ${leadFarm.farmerName}! Aap ke ${leadFarm.village} cluster (${totalAcres} acres · ${totalTonnes.toFixed(1)}t) ke liye ${operator.name} ki baler gaari rawana ho gayi hai. Driver ${operator.driverName} (${operator.phone}) ~${winner.etaMinutes} min mein pohanchega. Kissan ki qeemat: PKR 0. PKR ${burningFineAvoidedPkr.toLocaleString()} chalan se bachao!`,
      highlights: [
        `ETA: ~${winner.etaMinutes} mins`,
        'Farmer Cost: PKR 0',
        `Fine Avoided: PKR ${burningFineAvoidedPkr.toLocaleString()}`,
      ],
    },
    driver: {
      recipientLabel: `${operator.driverName} · ${operator.name}`,
      phoneLabel: operator.phone,
      message: `DISPATCH ORDER #PG-25T: ${operator.equipment} lekar ${villageList} cluster (${farms.length} khet, ${totalTonnes.toFixed(1)}t) pohanchein (${winner.opDistKm} km door). Urgent: ${minSowingDays} din mein bijai hai. Baling ke baad load ${buyer.name} (${buyer.gateLabel}, ${winner.haulDistKm} km) par utarein. Baling payout: PKR ${winner.balingCostPkr.toLocaleString()} + Transport PKR ${winner.transportCostPkr.toLocaleString()}.`,
      highlights: [
        `Route: ${winner.opDistKm} km + ${winner.haulDistKm} km`,
        `Load: ${totalTonnes.toFixed(1)}t (${farms.length} farms)`,
        `Payout: PKR ${(winner.balingCostPkr + winner.transportCostPkr).toLocaleString()}`,
      ],
    },
    buyer: {
      recipientLabel: buyer.name,
      phoneLabel: buyer.gateLabel,
      message: `GATE PASS CONFIRMED: ${totalTonnes.toFixed(1)} tonnes raw paddy straw (${farms.length} khet, ${villageList}) ${operator.name} ke zariye ${buyer.gateLabel} aa raha hai. Rate: PKR ${buyer.pricePerTonnePkr.toLocaleString()}/t (Total PKR ${winner.revenuePkr.toLocaleString()}). Imported coal se ${buyer.coalSavingsPct}% sasta · ${co2PreventedTonnes.toFixed(1)}t CO2 bachat.`,
      highlights: [
        `Coal Savings: ${buyer.coalSavingsPct}%`,
        `Gate Bill: PKR ${winner.revenuePkr.toLocaleString()}`,
        `CO2 Prevented: ${co2PreventedTonnes.toFixed(1)}t`,
      ],
    },
  };
}

export interface HotspotProximity {
  id: string;
  label: string;
  distanceKm: number;
  severity: FireHotspot['severity'];
  frpMw: number;
  detectedAgo: string;
}

export function computeHotspotProximity(
  lat: number,
  lng: number,
  hotspots: FireHotspot[]
): HotspotProximity[] {
  return hotspots
    .map((hs) => ({
      id: hs.id,
      label: hs.label,
      distanceKm: haversineKm(lat, lng, hs.lat, hs.lng),
      severity: hs.severity,
      frpMw: hs.frpMw,
      detectedAgo: hs.detectedAgo,
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export interface AutonomousDispatchOutput {
  selected_buyer_id: string;
  selected_operator_id: string;
  reasoning_summary: string;
  trade_off_note: string;
  farmer_whatsapp_msg: string;
  operator_whatsapp_msg: string;
  buyer_whatsapp_msg: string;
}

export function evaluateLogistics(
  farms: FarmRequest[],
  operators: Operator[],
  buyers: Buyer[],
  anchorFarm?: FarmRequest,
  parserMode: SystemState['lastParserMode'] = 'initial',
  intakeModelUsed?: string
): { updatedFarms: FarmRequest[]; result: ClusterResult } {
  const anchor = anchorFarm ?? farms[0];
  if (!anchor) {
    return {
      updatedFarms: [],
      result: {
        clusterId: null,
        unlocked: false,
        thresholdTonnes: CLUSTER_THRESHOLD_TONNES,
        radiusKm: CLUSTER_RADIUS_KM,
        clusteredFarmIds: [],
        totalAcres: 0,
        totalTonnes: 0,
        tonnesNeeded: CLUSTER_THRESHOLD_TONNES,
        centroid: null,
        burningFineAvoidedPkr: 0,
        co2PreventedTonnes: 0,
        farmerCostPkr: 0,
        evaluations: [],
        winner: null,
        dispatchCards: buildPendingDispatchCards(0, 0, CLUSTER_THRESHOLD_TONNES),
        agentTrace: [],
      },
    };
  }

  const nearbyFarms = farms.filter((farm) => {
    const dist = haversineKm(anchor.lat, anchor.lng, farm.lat, farm.lng);
    return dist <= CLUSTER_RADIUS_KM;
  });

  const totalAcres = roundTo(
    nearbyFarms.reduce((sum, f) => sum + f.acres, 0),
    2
  );
  const totalTonnes = roundTo(
    nearbyFarms.reduce((sum, f) => sum + f.tonnes, 0),
    2
  );
  const tonnesNeeded = roundTo(Math.max(0, CLUSTER_THRESHOLD_TONNES - totalTonnes), 2);
  const unlocked = totalTonnes >= CLUSTER_THRESHOLD_TONNES;

  const centroid =
    nearbyFarms.length > 0
      ? {
          lat: roundTo(
            nearbyFarms.reduce((sum, f) => sum + f.lat, 0) / nearbyFarms.length,
            5
          ),
          lng: roundTo(
            nearbyFarms.reduce((sum, f) => sum + f.lng, 0) / nearbyFarms.length,
            5
          ),
        }
      : null;

  const burningFineAvoidedPkr = Math.round(totalAcres * BURNING_FINE_PER_ACRE_PKR);
  const co2PreventedTonnes = roundTo(totalTonnes * CO2_TONNES_PER_TONNE_STRAW, 2);

  const evaluations: DealPairEvaluation[] = [];

  if (centroid) {
    for (const op of operators) {
      const opDistKm = haversineKm(op.lat, op.lng, centroid.lat, centroid.lng);
      for (const buyer of buyers) {
        const haulDistKm = haversineKm(centroid.lat, centroid.lng, buyer.lat, buyer.lng);
        const totalDistKm = roundTo(opDistKm + haulDistKm, 2);
        const revenuePkr = Math.round(totalTonnes * buyer.pricePerTonnePkr);
        const balingCostPkr = Math.round(totalTonnes * op.ratePerTonnePkr);
        const distanceOverheadPkr = Math.round(totalDistKm * DISTANCE_RATE_PKR_PER_KM);
        const handlingPremiumPkr = Math.round(totalTonnes * HANDLING_PREMIUM_PKR_PER_TONNE);
        const transportCostPkr = distanceOverheadPkr + handlingPremiumPkr;
        const netSurplusPkr = revenuePkr - balingCostPkr - transportCostPkr;
        const etaMinutes = Math.max(18, Math.round((opDistKm / 28) * 60 + 15));

        evaluations.push({
          pairId: `${op.id}->${buyer.id}`,
          operatorId: op.id,
          operatorName: op.name,
          operatorEquipment: op.equipment,
          buyerId: buyer.id,
          buyerName: buyer.name,
          buyerCoalSavingsPct: buyer.coalSavingsPct,
          eligible: buyer.acceptsRawRiceStraw,
          rejectionReason: buyer.acceptsRawRiceStraw
            ? null
            : 'Cannot burn raw high-silica rice straw directly without pelletizing',
          opDistKm,
          haulDistKm,
          totalDistKm,
          revenuePkr,
          balingCostPkr,
          distanceOverheadPkr,
          handlingPremiumPkr,
          transportCostPkr,
          netSurplusPkr,
          etaMinutes,
          isWinner: false,
        });
      }
    }
  }

  evaluations.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return b.netSurplusPkr - a.netSurplusPkr;
  });

  let winner: DealPairEvaluation | null = null;
  if (unlocked) {
    const firstEligible = evaluations.find((e) => e.eligible);
    if (firstEligible) {
      firstEligible.isWinner = true;
      winner = firstEligible;
    }
  }

  const clusteredIds = new Set(unlocked ? nearbyFarms.map((f) => f.id) : []);
  const updatedFarms = farms.map((f) => ({
    ...f,
    status: clusteredIds.has(f.id) ? ('clustered' as const) : ('waiting' as const),
  }));

  const winnerOp = winner ? operators.find((o) => o.id === winner.operatorId) : undefined;
  const winnerBuyer = winner ? buyers.find((b) => b.id === winner.buyerId) : undefined;

  const dispatchCards =
    unlocked && winner && winnerOp && winnerBuyer
      ? buildMatchedDispatchCards(
          nearbyFarms,
          totalAcres,
          totalTonnes,
          winner,
          winnerOp,
          winnerBuyer,
          burningFineAvoidedPkr,
          co2PreventedTonnes
        )
      : buildPendingDispatchCards(totalAcres, totalTonnes, tonnesNeeded);

  const rejectedCount = buyers.filter((b) => !b.acceptsRawRiceStraw).length;
  const traceNow = formatTraceTimestamp();
  const intakeBadge =
    intakeModelUsed ||
    (parserMode === 'offline-fallback'
      ? 'Deterministic Fallback'
      : parserMode === 'gemini-rate-limit-fallback'
        ? 'gemini-3.1-flash-lite'
        : 'gemini-3.5-flash-lite');

  const agentTrace: AgentTraceStep[] = [
    {
      id: 'trace-intake',
      stage: '1. Call 1: Field Voice Intake',
      status: 'completed',
      summary:
        parserMode === 'gemini' || parserMode === 'gemini-hybrid'
          ? `${intakeBadge} parsed request -> ${anchor.village} (${anchor.acres} ac, ${anchor.urgencyLevel || 'MEDIUM'})`
          : parserMode === 'gemini-rate-limit-fallback'
            ? `Intake processed (rate-limit fallback) -> ${anchor.village} (${anchor.acres} ac)`
            : parserMode === 'offline-fallback'
              ? `Offline deterministic parser -> ${anchor.village} (${anchor.acres} ac)`
              : parserMode === 'preset'
                ? `Preset intake -> ${anchor.village} (${anchor.acres} ac, ${anchor.daysToSowing}d to sowing)`
                : `Seeded queue loaded (${farms.length} waiting farms in corridor)`,
      detail: `Anchor (${anchor.lat.toFixed(4)}, ${anchor.lng.toFixed(4)}) · Crop: ${anchor.cropType || 'Paddy Rice'} · Yield ${TONNES_PER_ACRE} t/acre`,
      durationMs: parserMode === 'gemini' || parserMode === 'gemini-hybrid' ? 540 : 12,
      modelBadge: intakeBadge,
      timestamp: traceNow,
    },
    {
      id: 'trace-cluster',
      stage: '2. Haversine Spatial Clustering (8 km)',
      status: 'completed',
      summary: `Grouped ${nearbyFarms.length} farms within ${CLUSTER_RADIUS_KM} km -> ${totalAcres} acres (${totalTonnes.toFixed(1)}t)`,
      detail: centroid
        ? `Centroid (${centroid.lat.toFixed(4)}, ${centroid.lng.toFixed(4)}) · IDs: ${nearbyFarms.map((f) => f.id).join(', ')}`
        : 'No centroid computed',
      durationMs: 4,
      modelBadge: 'Deterministic Geo-Tool',
      timestamp: traceNow,
    },
    {
      id: 'trace-threshold',
      stage: '3. Commercial Threshold Gate (>= 25.0t)',
      status: unlocked ? 'completed' : 'waiting',
      summary: unlocked
        ? `Threshold met: ${totalTonnes.toFixed(1)}t >= ${CLUSTER_THRESHOLD_TONNES.toFixed(1)}t — Call 2 unlocked`
        : `Queued: ${totalTonnes.toFixed(1)}t < ${CLUSTER_THRESHOLD_TONNES.toFixed(1)}t (${tonnesNeeded.toFixed(1)}t short)`,
      detail: unlocked
        ? `Avoids PKR ${burningFineAvoidedPkr.toLocaleString()} in burning fines and ${co2PreventedTonnes.toFixed(1)}t CO2`
        : 'Awaiting 1 more neighboring farm within 8 km before running Call 2 dispatch agent',
      durationMs: 2,
      modelBadge: 'Deterministic Geo-Tool',
      timestamp: traceNow,
    },
    {
      id: 'trace-spec',
      stage: '4. Silica & Kiln Eligibility Check',
      status: rejectedCount > 0 ? 'rejected_filter' : 'completed',
      summary: `Filtered ${buyers.length} industrial buyers -> ${buyers.length - rejectedCount} eligible, ${rejectedCount} rejected`,
      detail:
        'Rejected BUY-3 (Sheikhupura Zig-Zag Kiln #19 @ PKR 8,200/t): cannot burn raw high-silica rice straw directly without pelletizing',
      durationMs: 3,
      modelBadge: 'Deterministic Geo-Tool',
      timestamp: traceNow,
    },
    {
      id: 'trace-econ',
      stage: '5. Call 2: Negotiation & Arbitrage',
      status: unlocked && winner ? 'completed' : 'waiting',
      summary: winner
        ? `Selected ${winner.operatorName} -> ${winner.buyerName} (+PKR ${winner.netSurplusPkr.toLocaleString()} net)`
        : 'Skipped Call 2 until >= 25.0t commercial pickup threshold is reached',
      detail: winner
        ? `Skipped BUY-3 Kiln due to silica limit; maximized surplus (Rev PKR ${winner.revenuePkr.toLocaleString()} - Bale PKR ${winner.balingCostPkr.toLocaleString()} - Haul PKR ${winner.transportCostPkr.toLocaleString()})`
        : `Formula: (op_dist + haul_dist) * ${DISTANCE_RATE_PKR_PER_KM} + tonnes * ${HANDLING_PREMIUM_PKR_PER_TONNE}`,
      durationMs: 5,
      modelBadge: parserMode === 'offline-fallback' ? 'Deterministic Fallback' : 'gemini-4-hydrogen',
      timestamp: traceNow,
    },
    {
      id: 'trace-dispatch',
      stage: '6. Roman Urdu WhatsApp Dispatch',
      status: unlocked && winner ? 'dispatched' : 'waiting',
      summary:
        unlocked && winner
          ? `3 role cards ready (Farmer ETA ~${winner.etaMinutes}m, Driver Gate Route, Buyer Intake)`
          : 'Standby broadcast active for farmers & operators',
      detail: 'Farmer fee fixed at PKR 0; baling & haulage subsidized by industrial biomass spread',
      durationMs: 6,
      modelBadge: parserMode === 'offline-fallback' ? 'Deterministic Fallback' : 'gemini-4-hydrogen',
      timestamp: traceNow,
    },
  ];

  const defaultReasoning =
    unlocked && winner
      ? `Dispatched ${winner.operatorName} to deliver ${totalTonnes.toFixed(1)}t straw to ${winner.buyerName}, yielding +PKR ${winner.netSurplusPkr.toLocaleString()} net surplus at PKR 0 farmer cost. Skipped BUY-3 (Sheikhupura Zig-Zag Kiln #19) despite its PKR 8,200/t headline rate because raw high-silica rice straw cannot be burned directly without pelletizing.`
      : undefined;

  const defaultTradeOff =
    unlocked && winner
      ? `Chose ${winner.buyerName} (${winner.buyerCoalSavingsPct}% coal savings) over raw-ineligible Brick Kiln BUY-3 and lower-margin mill options.`
      : undefined;

  return {
    updatedFarms,
    result: {
      clusterId: unlocked ? `CL-${nearbyFarms.map((f) => f.id.replace('F-', '')).join('-')}` : null,
      unlocked,
      thresholdTonnes: CLUSTER_THRESHOLD_TONNES,
      radiusKm: CLUSTER_RADIUS_KM,
      clusteredFarmIds: nearbyFarms.map((f) => f.id),
      totalAcres,
      totalTonnes,
      tonnesNeeded,
      centroid,
      burningFineAvoidedPkr,
      co2PreventedTonnes,
      farmerCostPkr: 0,
      evaluations,
      winner,
      dispatchCards,
      agentTrace,
      reasoningSummary: defaultReasoning,
      tradeOffNote: defaultTradeOff,
    },
  };
}

export function applyAgentDispatchOverrides(
  result: ClusterResult,
  operators: Operator[],
  buyers: Buyer[],
  agentOutput: AutonomousDispatchOutput,
  modelUsed: string,
  durationMs: number,
  hotspotProximitySummary?: string
): ClusterResult {
  if (!result.unlocked || !result.winner) {
    return result;
  }

  const requestedPair = result.evaluations.find(
    (e) =>
      e.eligible &&
      e.operatorId === agentOutput.selected_operator_id &&
      e.buyerId === agentOutput.selected_buyer_id
  );

  // Enforce deterministic engineering spec & profitability guard: never allow an ineligible pair like BUY-3
  const selectedPair = requestedPair ?? result.winner;
  const updatedEvaluations = result.evaluations.map((ev) => ({
    ...ev,
    isWinner: ev.pairId === selectedPair.pairId,
  }));

  const op = operators.find((o) => o.id === selectedPair.operatorId);
  const buyer = buyers.find((b) => b.id === selectedPair.buyerId);

  const dispatchCards: DispatchCards = {
    farmer: {
      ...result.dispatchCards.farmer,
      message: agentOutput.farmer_whatsapp_msg?.trim() || result.dispatchCards.farmer.message,
      highlights: [
        `ETA: ~${selectedPair.etaMinutes} mins`,
        'Farmer Cost: PKR 0',
        `Fine Avoided: PKR ${result.burningFineAvoidedPkr.toLocaleString()}`,
      ],
    },
    driver: {
      ...result.dispatchCards.driver,
      recipientLabel: op ? `${op.driverName} · ${op.name}` : result.dispatchCards.driver.recipientLabel,
      phoneLabel: op?.phone || result.dispatchCards.driver.phoneLabel,
      message: agentOutput.operator_whatsapp_msg?.trim() || result.dispatchCards.driver.message,
      highlights: [
        `Route: ${selectedPair.opDistKm} km + ${selectedPair.haulDistKm} km`,
        `Load: ${result.totalTonnes.toFixed(1)}t (${result.clusteredFarmIds.length} farms)`,
        `Payout: PKR ${(selectedPair.balingCostPkr + selectedPair.transportCostPkr).toLocaleString()}`,
      ],
    },
    buyer: {
      ...result.dispatchCards.buyer,
      recipientLabel: buyer?.name || result.dispatchCards.buyer.recipientLabel,
      phoneLabel: buyer?.gateLabel || result.dispatchCards.buyer.phoneLabel,
      message: agentOutput.buyer_whatsapp_msg?.trim() || result.dispatchCards.buyer.message,
      highlights: [
        `Coal Savings: ${selectedPair.buyerCoalSavingsPct}%`,
        `Gate Bill: PKR ${selectedPair.revenuePkr.toLocaleString()}`,
        `CO2 Prevented: ${result.co2PreventedTonnes.toFixed(1)}t`,
      ],
    },
  };

  const reasoningSummary = agentOutput.reasoning_summary?.trim() || result.reasoningSummary;
  const tradeOffNote = agentOutput.trade_off_note?.trim() || result.tradeOffNote;

  const dispatchNow = formatTraceTimestamp();
  const updatedTrace = result.agentTrace.map((step) => {
    if (step.id === 'trace-econ') {
      return {
        ...step,
        stage: '5. Call 2: Negotiation & Arbitrage',
        status: 'completed' as const,
        summary: `${modelUsed} selected ${selectedPair.operatorName} -> ${selectedPair.buyerName} (+PKR ${selectedPair.netSurplusPkr.toLocaleString()} net)`,
        detail: reasoningSummary || step.detail,
        durationMs,
        modelBadge: modelUsed,
        timestamp: dispatchNow,
      };
    }
    if (step.id === 'trace-dispatch') {
      return {
        ...step,
        status: 'dispatched' as const,
        summary: `Roman Urdu WhatsApp cards authored via ${modelUsed} (ETA ~${selectedPair.etaMinutes}m, PKR 0 farmer fee)`,
        detail: tradeOffNote || step.detail,
        modelBadge: modelUsed,
        timestamp: dispatchNow,
      };
    }
    return step;
  });

  return {
    ...result,
    evaluations: updatedEvaluations,
    winner: { ...selectedPair, isWinner: true },
    dispatchCards,
    agentTrace: updatedTrace,
    reasoningSummary,
    tradeOffNote,
    dispatchModelUsed: modelUsed,
    hotspotProximitySummary,
  };
}

export function parseRomanOrUrduFallback(
  text: string,
  fallbackPin: { label: string; lat: number; lng: number }
): {
  farmerName: string;
  village: string;
  lat: number;
  lng: number;
  acres: number;
  daysToSowing: number;
  transcript: string;
} {
  const lower = text.toLowerCase();

  let village = fallbackPin.label;
  let lat = fallbackPin.lat;
  let lng = fallbackPin.lng;

  if (lower.includes('muridke') || lower.includes('مریدکے')) {
    village = 'Muridke East';
    lat = 31.8005;
    lng = 74.2580;
  } else if (lower.includes('ksk') || lower.includes('kala shah') || lower.includes('کالا شاہ')) {
    village = 'Kala Shah Kaku (KSK)';
    lat = 31.7560;
    lng = 74.2650;
  } else if (lower.includes('narang') || lower.includes('نارنگ')) {
    village = 'Narang Link Rd';
    lat = 31.7920;
    lng = 74.2420;
  } else if (lower.includes('ferozewala') || lower.includes('فیروزوالہ')) {
    village = 'Ferozewala Stop';
    lat = 31.7410;
    lng = 74.2310;
  } else if (lower.includes('sheikhupura') || lower.includes('شیخوپورہ')) {
    village = 'Sheikhupura East';
    lat = 31.7205;
    lng = 74.0350;
  }

  const acreMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:acre|acres|killa|kille|ایکڑ|کلے)/i);
  const acres = acreMatch ? Math.min(25, Math.max(1, parseFloat(acreMatch[1]))) : 4;

  const dayMatch = lower.match(/(\d+)\s*(?:day|days|din|دن)/i);
  const daysToSowing = dayMatch ? Math.min(14, Math.max(1, parseInt(dayMatch[1], 10))) : 2;

  return {
    farmerName: 'Kissan Voice Request',
    village,
    lat,
    lng,
    acres,
    daysToSowing,
    transcript:
      text.trim() ||
      `${village} mein ${acres} acre parali uthwani hai, ${daysToSowing} din mein gandum ki bijai hai.`,
  };
}

export function verifyAndSettleCluster(
  state: SystemState,
  params: {
    captureMethod: 'photo_upload' | 'simulated_capture';
    photoFileName?: string;
    photoPreviewUrl?: string;
    now?: Date;
  }
): SystemState {
  const { activeCluster } = state;
  if (!activeCluster.unlocked || !activeCluster.winner) {
    return state;
  }

  const now = params.now ?? new Date();
  const winner = activeCluster.winner;
  const buyer = state.buyers.find((b) => b.id === winner.buyerId);
  const verifiedAt = formatTraceTimestamp(now);
  const timeShort = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const dateShort = now.toLocaleDateString('en-US', {
    day: '2-digit',
    month: 'short',
  });
  const gateInTimestamp = `${timeShort} · ${dateShort}`;
  const gpsStamp = activeCluster.centroid
    ? `${activeCluster.centroid.lat.toFixed(4)} N, ${activeCluster.centroid.lng.toFixed(4)} E`
    : state.activePin.sublabel;

  const operatorPayoutPkr = winner.balingCostPkr + winner.transportCostPkr;
  const farmerRebateTotalPkr = Math.round(activeCluster.totalAcres * FARMER_REBATE_PER_ACRE_PKR);
  const ticketSuffix = activeCluster.clusterId
    ? activeCluster.clusterId.replace('CL-', '')
    : '25T';
  const weighbridgeTicketId = `WB-${ticketSuffix}`;

  const receipt: FieldVerificationReceipt = {
    status: 'verified_settled',
    captureMethod: params.captureMethod,
    verifiedAt,
    gateInTimestamp,
    gpsStamp,
    photoFileName: params.photoFileName,
    photoPreviewUrl: params.photoPreviewUrl,
    verifiedWeightTonnes: activeCluster.totalTonnes,
    verifiedAcres: activeCluster.totalAcres,
    operatorName: winner.operatorName,
    operatorPayoutPkr,
    balingCostPkr: winner.balingCostPkr,
    transportCostPkr: winner.transportCostPkr,
    payoutChannel: 'Easypaisa / JazzCash Business',
    buyerName: winner.buyerName,
    buyerGateLabel: buyer?.gateLabel || 'Industrial Gate',
    buyerInvoicePkr: winner.revenuePkr,
    buyerCoalSavingsPct: winner.buyerCoalSavingsPct,
    farmerClearingFeePkr: 0,
    farmerRebatePerAcrePkr: FARMER_REBATE_PER_ACRE_PKR,
    farmerRebateTotalPkr,
    burningFineAvoidedPerAcrePkr: BURNING_FINE_PER_ACRE_PKR,
    burningFineAvoidedTotalPkr: activeCluster.burningFineAvoidedPkr,
    weighbridgeTicketId,
  };

  const verifyStep: AgentTraceStep = {
    id: 'trace-verify',
    stage: '5. Weighbridge & Field Verification',
    status: 'completed',
    summary: `Weighbridge & Field Verified -> Micro-Payouts Settled (${activeCluster.totalTonnes.toFixed(1)}t · PKR ${operatorPayoutPkr.toLocaleString()} settled)`,
    detail: `Ticket ${weighbridgeTicketId} at ${buyer?.gateLabel || winner.buyerName} · Farmer PKR 0 fee + PKR ${farmerRebateTotalPkr.toLocaleString()} quality straw rebate`,
    durationMs: 14,
    modelBadge: 'field-verify',
    timestamp: verifiedAt,
  };

  const baseTrace = activeCluster.agentTrace.filter((step) => step.id !== 'trace-verify');
  const nextTrace = [...baseTrace, verifyStep];

  const settlementMsg = {
    id: `MSG-V-${now.getTime()}`,
    sender: 'system' as const,
    title: 'Weighbridge Verified & Settled',
    body: `${activeCluster.totalTonnes.toFixed(1)}t khet-cleared parali ${winner.buyerName} gate par verify ho gayi! ${winner.operatorName} ko PKR ${operatorPayoutPkr.toLocaleString()} (${receipt.payoutChannel}) aur kissano ko PKR ${farmerRebateTotalPkr.toLocaleString()} quality straw rebate jari kar diya gaya.`,
    timestamp: timeShort,
    meta: `Ticket ${weighbridgeTicketId} · ${gpsStamp}`,
  };

  const existingWithoutPriorVerify = state.messages.filter(
    (m) => m.title !== 'Weighbridge Verified & Settled'
  );

  return {
    ...state,
    activeCluster: {
      ...activeCluster,
      agentTrace: nextTrace,
      verification: receipt,
    },
    messages: [...existingWithoutPriorVerify, settlementMsg],
    lastUpdatedAt: now.toISOString(),
  };
}

