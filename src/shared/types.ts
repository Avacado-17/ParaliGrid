export type FarmStatus = 'waiting' | 'clustered';

export interface FarmRequest {
  id: string;
  farmerName: string;
  village: string;
  lat: number;
  lng: number;
  acres: number;
  tonnes: number;
  daysToSowing: number;
  status: FarmStatus;
  createdAt: string;
  transcript?: string;
  cropType?: string;
  urgencyLevel?: 'HIGH' | 'MEDIUM' | 'LOW';
  isUserSubmitted?: boolean;
}

export interface Operator {
  id: string;
  name: string;
  lat: number;
  lng: number;
  equipment: string;
  ratePerTonnePkr: number;
  driverName: string;
  phone: string;
}

export interface Buyer {
  id: string;
  name: string;
  lat: number;
  lng: number;
  acceptsRawRiceStraw: boolean;
  pricePerTonnePkr: number;
  coalSavingsPct: number;
  gateLabel: string;
  specNote: string;
}

export interface FireHotspot {
  id: string;
  label: string;
  lat: number;
  lng: number;
  severity: 'medium' | 'high' | 'critical';
  frpMw: number;
  detectedAgo: string;
}

export interface VillagePin {
  id: string;
  label: string;
  sublabel: string;
  lat: number;
  lng: number;
}

export interface DealPairEvaluation {
  pairId: string;
  operatorId: string;
  operatorName: string;
  operatorEquipment: string;
  buyerId: string;
  buyerName: string;
  buyerCoalSavingsPct: number;
  eligible: boolean;
  rejectionReason: string | null;
  opDistKm: number;
  haulDistKm: number;
  totalDistKm: number;
  revenuePkr: number;
  balingCostPkr: number;
  distanceOverheadPkr: number;
  handlingPremiumPkr: number;
  transportCostPkr: number;
  netSurplusPkr: number;
  etaMinutes: number;
  isWinner: boolean;
}

export interface DispatchCards {
  farmer: {
    recipientLabel: string;
    phoneLabel: string;
    message: string;
    highlights: string[];
  };
  driver: {
    recipientLabel: string;
    phoneLabel: string;
    message: string;
    highlights: string[];
  };
  buyer: {
    recipientLabel: string;
    phoneLabel: string;
    message: string;
    highlights: string[];
  };
}

export interface AgentTraceStep {
  id: string;
  stage: string;
  status: 'completed' | 'running' | 'waiting' | 'rejected_filter' | 'dispatched';
  summary: string;
  detail: string;
  durationMs: number;
  modelBadge?: string;
  timestamp?: string;
}

export interface FieldVerificationReceipt {
  status: 'verified_settled';
  captureMethod: 'photo_upload' | 'simulated_capture';
  verifiedAt: string;
  gateInTimestamp: string;
  gpsStamp: string;
  photoFileName?: string;
  photoPreviewUrl?: string;
  verifiedWeightTonnes: number;
  verifiedAcres: number;
  operatorName: string;
  operatorPayoutPkr: number;
  balingCostPkr: number;
  transportCostPkr: number;
  payoutChannel: string;
  buyerName: string;
  buyerGateLabel: string;
  buyerInvoicePkr: number;
  buyerCoalSavingsPct: number;
  farmerClearingFeePkr: number;
  farmerRebatePerAcrePkr: number;
  farmerRebateTotalPkr: number;
  burningFineAvoidedPerAcrePkr: number;
  burningFineAvoidedTotalPkr: number;
  weighbridgeTicketId: string;
}

export interface ClusterResult {
  clusterId: string | null;
  unlocked: boolean;
  thresholdTonnes: number;
  radiusKm: number;
  clusteredFarmIds: string[];
  totalAcres: number;
  totalTonnes: number;
  tonnesNeeded: number;
  centroid: { lat: number; lng: number } | null;
  burningFineAvoidedPkr: number;
  co2PreventedTonnes: number;
  farmerCostPkr: number;
  evaluations: DealPairEvaluation[];
  winner: DealPairEvaluation | null;
  dispatchCards: DispatchCards;
  agentTrace: AgentTraceStep[];
  reasoningSummary?: string;
  tradeOffNote?: string;
  dispatchModelUsed?: string;
  hotspotProximitySummary?: string;
  verification?: FieldVerificationReceipt | null;
}

export interface WhatsAppMessage {
  id: string;
  sender: 'farmer' | 'system' | 'driver';
  title: string;
  body: string;
  timestamp: string;
  meta?: string;
}

export interface SystemState {
  farms: FarmRequest[];
  operators: Operator[];
  buyers: Buyer[];
  hotspots: FireHotspot[];
  villagePins: VillagePin[];
  activePin: VillagePin;
  isRelocatedZone: boolean;
  activeCluster: ClusterResult;
  messages: WhatsAppMessage[];
  lastParserMode:
    | 'gemini'
    | 'gemini-hybrid'
    | 'gemini-rate-limit-fallback'
    | 'offline-fallback'
    | 'preset'
    | 'initial';
  fallbackNotice?: string | null;
  lastUpdatedAt: string;
}
