import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import {
  INITIAL_MESSAGES,
  PRESET_REQUESTS,
  SEED_BUYERS,
  SEED_FARMS,
  SEED_HOTSPOTS,
  SEED_OPERATORS,
  VILLAGE_PINS,
} from '../shared/seedData';
import {
  acresToTonnes,
  applyAgentDispatchOverrides,
  buildRelocatedEntities,
  computeHotspotProximity,
  evaluateLogistics,
  formatTraceTimestamp,
  parseRomanOrUrduFallback,
  shouldRelocateForPin,
  type AutonomousDispatchOutput,
} from '../shared/logisticsEngine';
import type {
  AgentTraceStep,
  Buyer,
  ClusterResult,
  FarmRequest,
  Operator,
  SystemState,
  VillagePin,
  WhatsAppMessage,
} from '../shared/types';

dotenv.config();

// Keep payloads strictly below Vercel's 4.5 MB serverless body cap
export const MAX_AUDIO_BYTES = Math.floor(3.8 * 1024 * 1024); // 3.8 MB raw binary cap
export const MAX_JSON_BODY_LIMIT = '4mb';
const MAX_FARMS_COUNT = 50;
const MAX_ENTITIES_COUNT = 20;
const MAX_MESSAGES_COUNT = 100;

const ALLOWED_AUDIO_MIMES = [
  'audio/webm',
  'audio/mp4',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mpeg',
  'audio/aac',
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_BYTES,
    fieldSize: 1024 * 1024, // 1 MB max per non-file form field (e.g. waitingFarms JSON)
  },
});

function handleOptionalAudioUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    upload.single('audio')(req, res, (err: unknown) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });
}

function normalizeAudioMime(rawMime?: string): string {
  const base = (rawMime || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-wav') return 'audio/wav';
  return ALLOWED_AUDIO_MIMES.includes(base) ? base : 'audio/webm';
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

interface GeminiClientEntry {
  source: 'primary' | 'backup';
  client: GoogleGenAI;
}

function isUsableApiKey(raw?: string): raw is string {
  const trimmed = raw?.trim();
  return Boolean(
    trimmed &&
      trimmed !== 'MY_GEMINI_API_KEY' &&
      trimmed !== 'MY_BACKUP_GEMINI_API_KEY'
  );
}

export function getGeminiClients(): GeminiClientEntry[] {
  const entries: GeminiClientEntry[] = [];
  const primaryKey = process.env.GEMINI_API_KEY;
  const backupKey = process.env.GEMINI_BACKUP_API_KEY;

  if (isUsableApiKey(primaryKey)) {
    entries.push({
      source: 'primary',
      client: new GoogleGenAI({
        apiKey: primaryKey.trim(),
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    });
  }

  if (isUsableApiKey(backupKey) && backupKey.trim() !== primaryKey?.trim()) {
    entries.push({
      source: 'backup',
      client: new GoogleGenAI({
        apiKey: backupKey.trim(),
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    });
  }

  return entries;
}

function isTransientOverloadOrRateLimit(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status =
    (err as { status?: number; code?: number } | null)?.status ??
    (err as { code?: number } | null)?.code;
  return (
    status === 429 ||
    status === 503 ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('rate limit') ||
    msg.includes('quota')
  );
}

function isAuthOrKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status =
    (err as { status?: number; code?: number } | null)?.status ??
    (err as { code?: number } | null)?.code;
  return (
    status === 401 ||
    status === 403 ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('permission_denied')
  );
}

function isModelNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status =
    (err as { status?: number; code?: number } | null)?.status ??
    (err as { code?: number } | null)?.code;
  return status === 404 || msg.includes('404') || msg.includes('not_found') || msg.includes('not found');
}

function formatReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('429') || raw.toLowerCase().includes('resource_exhausted') || raw.toLowerCase().includes('quota')) {
    return 'rate limit (429)';
  }
  if (raw.includes('503') || raw.toLowerCase().includes('unavailable') || raw.toLowerCase().includes('high demand')) {
    return 'temporary service demand (503)';
  }
  if (raw.includes('404') || raw.toLowerCase().includes('not_found')) {
    return 'model alias unavailable (404)';
  }
  return raw.slice(0, 90);
}

export function createInitialState(options?: { clearMessages?: boolean }): SystemState {
  const seeded = SEED_FARMS.map((f) => ({ ...f }));
  const { updatedFarms, result } = evaluateLogistics(
    seeded,
    SEED_OPERATORS.map((o) => ({ ...o })),
    SEED_BUYERS.map((b) => ({ ...b })),
    seeded[0],
    'initial'
  );
  return {
    farms: updatedFarms,
    operators: SEED_OPERATORS.map((o) => ({ ...o })),
    buyers: SEED_BUYERS.map((b) => ({ ...b })),
    hotspots: SEED_HOTSPOTS.map((h) => ({ ...h })),
    villagePins: VILLAGE_PINS.map((v) => ({ ...v })),
    activePin: { ...VILLAGE_PINS[0] },
    isRelocatedZone: false,
    activeCluster: result,
    messages: options?.clearMessages ? [] : INITIAL_MESSAGES.map((m) => ({ ...m })),
    lastParserMode: 'initial',
    fallbackNotice: null,
    lastUpdatedAt: new Date().toISOString(),
  };
}

function sanitizeNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function parseJsonOrValue(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return JSON.parse(trimmed);
}

function sanitizeFarmList(raw: unknown): FarmRequest[] {
  if (!Array.isArray(raw)) {
    throw new Error('waitingFarms must be an array.');
  }
  if (raw.length > MAX_FARMS_COUNT) {
    throw new Error(`waitingFarms cannot exceed ${MAX_FARMS_COUNT} entries.`);
  }
  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Invalid farm entry at index ${idx}.`);
    }
    const rec = item as Record<string, unknown>;
    const lat = sanitizeNumber(rec.lat, -85, 85, NaN);
    const lng = sanitizeNumber(rec.lng, -180, 180, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error(`Invalid coordinates for farm at index ${idx}.`);
    }
    const acres = sanitizeNumber(rec.acres, 0.5, 100, 4);
    const daysToSowing = Math.round(sanitizeNumber(rec.daysToSowing, 1, 30, 3));
    const urgency: FarmRequest['urgencyLevel'] =
      rec.urgencyLevel === 'HIGH' || rec.urgencyLevel === 'MEDIUM' || rec.urgencyLevel === 'LOW'
        ? rec.urgencyLevel
        : daysToSowing <= 2
          ? 'HIGH'
          : daysToSowing <= 5
            ? 'MEDIUM'
            : 'LOW';

    return {
      id: sanitizeString(rec.id, 32, `F-${101 + idx}`),
      farmerName: sanitizeString(rec.farmerName, 80, 'Kissan Request'),
      village: sanitizeString(rec.village, 80, 'Muridke East'),
      lat,
      lng,
      acres,
      tonnes: acresToTonnes(acres),
      daysToSowing,
      status: rec.status === 'clustered' ? 'clustered' : 'waiting',
      createdAt: sanitizeString(rec.createdAt, 32, formatNowTime()),
      transcript: typeof rec.transcript === 'string' ? rec.transcript.slice(0, 320) : undefined,
      cropType: typeof rec.cropType === 'string' ? rec.cropType.slice(0, 60) : undefined,
      urgencyLevel: urgency,
      isUserSubmitted: rec.isUserSubmitted === true,
    };
  });
}

function sanitizeOperators(raw: unknown): Operator[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return SEED_OPERATORS.map((o) => ({ ...o }));
  }
  return raw.slice(0, MAX_ENTITIES_COUNT).map((item, idx) => {
    const fallback = SEED_OPERATORS[idx % SEED_OPERATORS.length];
    if (!item || typeof item !== 'object') return { ...fallback };
    const rec = item as Record<string, unknown>;
    return {
      id: sanitizeString(rec.id, 24, fallback.id),
      name: sanitizeString(rec.name, 80, fallback.name),
      lat: sanitizeNumber(rec.lat, -85, 85, fallback.lat),
      lng: sanitizeNumber(rec.lng, -180, 180, fallback.lng),
      equipment: sanitizeString(rec.equipment, 100, fallback.equipment),
      ratePerTonnePkr: Math.round(sanitizeNumber(rec.ratePerTonnePkr, 100, 50000, fallback.ratePerTonnePkr)),
      driverName: sanitizeString(rec.driverName, 80, fallback.driverName),
      phone: sanitizeString(rec.phone, 32, fallback.phone),
    };
  });
}

function sanitizeBuyers(raw: unknown): Buyer[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return SEED_BUYERS.map((b) => ({ ...b }));
  }
  return raw.slice(0, MAX_ENTITIES_COUNT).map((item, idx) => {
    const fallback = SEED_BUYERS[idx % SEED_BUYERS.length];
    if (!item || typeof item !== 'object') return { ...fallback };
    const rec = item as Record<string, unknown>;
    return {
      id: sanitizeString(rec.id, 24, fallback.id),
      name: sanitizeString(rec.name, 100, fallback.name),
      lat: sanitizeNumber(rec.lat, -85, 85, fallback.lat),
      lng: sanitizeNumber(rec.lng, -180, 180, fallback.lng),
      acceptsRawRiceStraw:
        typeof rec.acceptsRawRiceStraw === 'boolean'
          ? rec.acceptsRawRiceStraw
          : fallback.acceptsRawRiceStraw,
      pricePerTonnePkr: Math.round(sanitizeNumber(rec.pricePerTonnePkr, 500, 100000, fallback.pricePerTonnePkr)),
      coalSavingsPct: Math.round(sanitizeNumber(rec.coalSavingsPct, 0, 100, fallback.coalSavingsPct)),
      gateLabel: sanitizeString(rec.gateLabel, 100, fallback.gateLabel),
      specNote: sanitizeString(rec.specNote, 180, fallback.specNote),
    };
  });
}

function sanitizeMessages(raw: unknown, fallbackMessages: WhatsAppMessage[]): WhatsAppMessage[] {
  if (!Array.isArray(raw)) {
    return fallbackMessages.map((m) => ({ ...m }));
  }
  return raw.slice(-MAX_MESSAGES_COUNT).flatMap((item, idx) => {
    if (!item || typeof item !== 'object') return [];
    const rec = item as Record<string, unknown>;
    const sender: WhatsAppMessage['sender'] =
      rec.sender === 'farmer' || rec.sender === 'driver' ? rec.sender : 'system';
    return [
      {
        id: sanitizeString(rec.id, 48, `MSG-${idx}`),
        sender,
        title: sanitizeString(rec.title, 100, 'ParaliGrid Update'),
        body: sanitizeString(rec.body, 600, ''),
        timestamp: sanitizeString(rec.timestamp, 32, formatNowTime()),
        meta: typeof rec.meta === 'string' ? rec.meta.slice(0, 120) : undefined,
      },
    ];
  });
}

function sanitizeActivePin(body: Record<string, unknown>): VillagePin {
  const defaultPin = VILLAGE_PINS[0];
  let parsedPin: Record<string, unknown> | undefined;
  try {
    const candidate = parseJsonOrValue(body.activePin ?? body.pin);
    if (candidate && typeof candidate === 'object') {
      parsedPin = candidate as Record<string, unknown>;
    }
  } catch {
    parsedPin = undefined;
  }

  const lat = sanitizeNumber(body.lat ?? parsedPin?.lat, -85, 85, defaultPin.lat);
  const lng = sanitizeNumber(body.lng ?? parsedPin?.lng, -180, 180, defaultPin.lng);
  const label =
    sanitizeString(body.pinLabel ?? parsedPin?.label, 60) || defaultPin.label;
  const id = sanitizeString(parsedPin?.id, 40) || defaultPin.id;

  return {
    id,
    label,
    sublabel: `${lat.toFixed(4)} N, ${lng.toFixed(4)} E`,
    lat,
    lng,
  };
}

function sanitizeParserMode(raw: unknown): SystemState['lastParserMode'] {
  if (
    raw === 'gemini' ||
    raw === 'gemini-hybrid' ||
    raw === 'gemini-rate-limit-fallback' ||
    raw === 'offline-fallback' ||
    raw === 'preset' ||
    raw === 'initial'
  ) {
    return raw;
  }
  return 'initial';
}

function matchVillageCoords(
  villageName: string,
  fallbackPin: { label: string; lat: number; lng: number },
  isRelocatedZone: boolean
): { village: string; lat: number; lng: number } {
  if (isRelocatedZone) {
    return {
      village: fallbackPin.label,
      lat: fallbackPin.lat,
      lng: fallbackPin.lng,
    };
  }
  const lower = villageName.toLowerCase();
  for (const pin of VILLAGE_PINS) {
    const key = pin.label.toLowerCase().split('(')[0].trim();
    if (lower.includes(key) || (lower.includes('ksk') && pin.id === 'PIN-KSK')) {
      return { village: pin.label, lat: pin.lat, lng: pin.lng };
    }
  }
  return {
    village: villageName.trim() || fallbackPin.label,
    lat: fallbackPin.lat,
    lng: fallbackPin.lng,
  };
}

function buildMessagesForSubmission(
  farm: FarmRequest,
  nextResult: ClusterResult
): WhatsAppMessage[] {
  const now = formatNowTime();
  const farmerMsg: WhatsAppMessage = {
    id: `MSG-F-${Date.now()}`,
    sender: 'farmer',
    title: `${farm.farmerName} · ${farm.village}`,
    body:
      farm.transcript ||
      `${farm.acres} acres ${farm.cropType || 'parali'} uthwani hai (${farm.daysToSowing} din mein bijai).`,
    timestamp: now,
    meta: `${farm.acres} ac (${farm.tonnes.toFixed(1)}t) · ${farm.daysToSowing}d sowing · ${farm.urgencyLevel || 'MEDIUM'}`,
  };

  if (nextResult.unlocked && nextResult.winner) {
    const driverMsg: WhatsAppMessage = {
      id: `MSG-D-${Date.now() + 1}`,
      sender: 'driver',
      title: `${nextResult.winner.operatorName} Dispatched`,
      body: nextResult.dispatchCards.farmer.message,
      timestamp: now,
      meta: `Cluster ${nextResult.totalTonnes.toFixed(1)}t · ETA ~${nextResult.winner.etaMinutes} min · Farmer Fee PKR 0`,
    };
    return [farmerMsg, driverMsg];
  }

  const queueMsg: WhatsAppMessage = {
    id: `MSG-S-${Date.now() + 1}`,
    sender: 'system',
    title: 'Cluster Queue Updated',
    body: `Darkhwast darj ho gayi! Abhi ${nextResult.totalTonnes.toFixed(1)}t jama hain. 25.0t commercial pickup ke liye ${nextResult.tonnesNeeded.toFixed(1)}t mazeed darkaar hain.`,
    timestamp: now,
    meta: `${nextResult.clusteredFarmIds.length} farms within ${nextResult.radiusKm} km`,
  };
  return [farmerMsg, queueMsg];
}

interface Call1Extracted {
  farmer_name: string;
  village_hint: string;
  acres: number;
  crop_type: string;
  days_to_sowing: number;
  roman_urdu_transcript: string;
  urgency_level: 'HIGH' | 'MEDIUM' | 'LOW';
}

async function invokeCall1Model(
  ai: GoogleGenAI,
  model: string,
  contents: string | { parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> }
): Promise<Call1Extracted> {
  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          farmer_name: {
            type: Type.STRING,
            description: 'Farmer name mentioned or "Kissan Voice Request"',
          },
          village_hint: {
            type: Type.STRING,
            description: 'Village or area name mentioned, or active pin label',
          },
          acres: {
            type: Type.NUMBER,
            description: 'Number of acres (kille) of rice stubble, 1 to 100',
          },
          crop_type: {
            type: Type.STRING,
            description: 'Crop residue type, e.g. "Paddy Rice Straw (Parali)"',
          },
          days_to_sowing: {
            type: Type.INTEGER,
            description: 'Days remaining until wheat sowing, 1 to 14',
          },
          roman_urdu_transcript: {
            type: Type.STRING,
            description: 'Clear Roman Urdu transcription/summary of what the farmer said',
          },
          urgency_level: {
            type: Type.STRING,
            enum: ['HIGH', 'MEDIUM', 'LOW'],
            description: 'HIGH if <= 2 days to sowing, MEDIUM if 3-5 days, LOW if >= 6 days',
          },
        },
        required: [
          'farmer_name',
          'village_hint',
          'acres',
          'crop_type',
          'days_to_sowing',
          'roman_urdu_transcript',
          'urgency_level',
        ],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as Partial<Call1Extracted>;
  const days = Math.round(sanitizeNumber(parsed.days_to_sowing, 1, 14, 2));
  const urgency: 'HIGH' | 'MEDIUM' | 'LOW' =
    parsed.urgency_level === 'HIGH' ||
    parsed.urgency_level === 'MEDIUM' ||
    parsed.urgency_level === 'LOW'
      ? parsed.urgency_level
      : days <= 2
        ? 'HIGH'
        : days <= 5
          ? 'MEDIUM'
          : 'LOW';

  return {
    farmer_name: (parsed.farmer_name || 'Kissan Voice Request').slice(0, 60),
    village_hint: (parsed.village_hint || '').slice(0, 60),
    acres: sanitizeNumber(parsed.acres, 1, 100, 4),
    crop_type: (parsed.crop_type || 'Paddy Rice Straw').slice(0, 60),
    days_to_sowing: days,
    roman_urdu_transcript: (parsed.roman_urdu_transcript || '').slice(0, 280),
    urgency_level: urgency,
  };
}

async function runCall1WithClient(
  ai: GoogleGenAI,
  contents: string | { parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> }
): Promise<{ extracted: Call1Extracted; modelUsed: string }> {
  const primaryModel = 'gemini-3.5-flash-lite';
  try {
    const extracted = await invokeCall1Model(ai, primaryModel, contents);
    return { extracted, modelUsed: primaryModel };
  } catch (err: unknown) {
    if (isModelNotFoundError(err) || isTransientOverloadOrRateLimit(err)) {
      const fallbackModel = 'gemini-3.1-flash-lite';
      const extracted = await invokeCall1Model(ai, fallbackModel, contents);
      return { extracted, modelUsed: fallbackModel };
    }
    throw err;
  }
}

async function runCall1FieldVoiceIntake(params: {
  audioBuffer?: Buffer;
  audioBase64?: string;
  mimeType?: string;
  textHint?: string;
  presetKey?: keyof typeof PRESET_REQUESTS;
  fallbackPin: { label: string; lat: number; lng: number };
  isRelocatedZone: boolean;
  safeOfflineFallback: boolean;
}): Promise<{
  farmerName: string;
  village: string;
  lat: number;
  lng: number;
  acres: number;
  cropType: string;
  daysToSowing: number;
  urgencyLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  transcript: string;
  mode: 'gemini' | 'offline-fallback' | 'preset' | 'rate-limit-fallback';
  modelUsed: string;
  durationMs: number;
  notice: string | null;
}> {
  const startedAt = Date.now();
  const preset = params.presetKey ? PRESET_REQUESTS[params.presetKey] : undefined;

  const deterministicFallback = (
    notice: string | null,
    mode: 'offline-fallback' | 'preset' | 'rate-limit-fallback'
  ) => {
    if (preset) {
      const useActiveRelocated = params.isRelocatedZone;
      const lat = useActiveRelocated ? params.fallbackPin.lat : preset.lat;
      const lng = useActiveRelocated ? params.fallbackPin.lng : preset.lng;
      const village = useActiveRelocated ? params.fallbackPin.label : preset.village;
      return {
        farmerName: preset.farmerName,
        village,
        lat,
        lng,
        acres: preset.acres,
        cropType: 'Paddy Rice Straw',
        daysToSowing: preset.daysToSowing,
        urgencyLevel: (preset.daysToSowing <= 2 ? 'HIGH' : 'MEDIUM') as 'HIGH' | 'MEDIUM' | 'LOW',
        transcript: preset.transcript,
        mode,
        modelUsed: 'deterministic-fallback',
        durationMs: Math.max(8, Date.now() - startedAt),
        notice,
      };
    }

    const parsed = parseRomanOrUrduFallback(params.textHint || '', params.fallbackPin);
    return {
      farmerName: parsed.farmerName,
      village: params.isRelocatedZone ? params.fallbackPin.label : parsed.village,
      lat: params.isRelocatedZone ? params.fallbackPin.lat : parsed.lat,
      lng: params.isRelocatedZone ? params.fallbackPin.lng : parsed.lng,
      acres: parsed.acres,
      cropType: 'Paddy Rice Straw',
      daysToSowing: parsed.daysToSowing,
      urgencyLevel: (parsed.daysToSowing <= 2 ? 'HIGH' : 'MEDIUM') as 'HIGH' | 'MEDIUM' | 'LOW',
      transcript: parsed.transcript,
      mode,
      modelUsed: 'deterministic-fallback',
      durationMs: Math.max(8, Date.now() - startedAt),
      notice,
    };
  };

  if (params.safeOfflineFallback) {
    return deterministicFallback(
      'Safe Offline Fallback active — deterministic local intake used.',
      'offline-fallback'
    );
  }

  const clients = getGeminiClients();
  if (clients.length === 0) {
    return deterministicFallback(
      'GEMINI_API_KEY not configured — deterministic fallback used.',
      preset ? 'preset' : 'offline-fallback'
    );
  }

  const base64Audio =
    params.audioBuffer && params.audioBuffer.length > 0
      ? params.audioBuffer.toString('base64')
      : params.audioBase64;

  const textForPrompt = (preset?.transcript || params.textHint || '').trim();
  const promptInstruction = `You are Call 1 (Field Voice Intake Agent) for ParaliGrid in Pakistan.
Extract structured rice-stubble pickup fields from the farmer's Urdu, Punjabi, or Roman Urdu input.
Known Punjab corridor pins (only match if explicitly spoken): Muridke East (31.8005, 74.2580), Kala Shah Kaku / KSK (31.7560, 74.2650), Narang Link Rd (31.7920, 74.2420), Ferozewala Stop (31.7410, 74.2310), Sheikhupura East (31.7205, 74.0350).
Active farmer GPS/map pin: "${params.fallbackPin.label}" (${params.fallbackPin.lat.toFixed(4)}, ${params.fallbackPin.lng.toFixed(4)}).
If the farmer does not name a village, set village_hint to "${params.fallbackPin.label}".`;

  const contents = base64Audio
    ? {
        parts: [
          {
            inlineData: {
              mimeType: normalizeAudioMime(params.mimeType),
              data: base64Audio,
            },
          },
          {
            text: `${promptInstruction}\nOptional GPS context hint: "${textForPrompt}"`,
          },
        ],
      }
    : `${promptInstruction}\nFarmer message: "${textForPrompt}"`;

  let extracted: Call1Extracted | null = null;
  let modelUsed = 'gemini-3.5-flash-lite';
  let lastError: unknown = null;

  for (let i = 0; i < clients.length; i++) {
    const entry = clients[i];
    try {
      const outcome = await runCall1WithClient(entry.client, contents);
      extracted = outcome.extracted;
      modelUsed = outcome.modelUsed;
      break;
    } catch (err: unknown) {
      lastError = err;
      const canTryBackup =
        i < clients.length - 1 &&
        (isTransientOverloadOrRateLimit(err) || isAuthOrKeyError(err) || isModelNotFoundError(err));
      if (!canTryBackup) {
        break;
      }
    }
  }

  if (!extracted) {
    return deterministicFallback(
      `Call 1 switched to deterministic fallback (${formatReadableError(lastError)}).`,
      isTransientOverloadOrRateLimit(lastError)
        ? 'rate-limit-fallback'
        : preset
          ? 'preset'
          : 'offline-fallback'
    );
  }

  const coords =
    preset && !params.isRelocatedZone
      ? { village: preset.village, lat: preset.lat, lng: preset.lng }
      : matchVillageCoords(extracted.village_hint, params.fallbackPin, params.isRelocatedZone);

  return {
    farmerName: preset ? preset.farmerName : extracted.farmer_name,
    village: coords.village,
    lat: coords.lat,
    lng: coords.lng,
    acres: preset ? preset.acres : extracted.acres,
    cropType: extracted.crop_type,
    daysToSowing: preset ? preset.daysToSowing : extracted.days_to_sowing,
    urgencyLevel: extracted.urgency_level,
    transcript:
      extracted.roman_urdu_transcript ||
      textForPrompt ||
      `${coords.village} mein ${extracted.acres} acre parali uthwani hai.`,
    mode: 'gemini',
    modelUsed,
    durationMs: Math.max(10, Date.now() - startedAt),
    notice: null,
  };
}

async function invokeCall2Model(
  ai: GoogleGenAI,
  model: string,
  prompt: string
): Promise<AutonomousDispatchOutput> {
  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction:
        'You are the ParaliGrid Autonomous Dispatch & Negotiation Agent for Pakistan. Maximize net_surplus_pkr among ELIGIBLE buyers only, keep farmer cost strictly at PKR 0, explicitly explain why BUY-3 Brick Kiln was skipped (raw high-silica rice straw cannot be burned directly without pelletizing), and write warm, natural, respectful Roman Urdu WhatsApp messages for the farmer and baler driver.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          selected_buyer_id: { type: Type.STRING },
          selected_operator_id: { type: Type.STRING },
          reasoning_summary: { type: Type.STRING },
          trade_off_note: { type: Type.STRING },
          farmer_whatsapp_msg: { type: Type.STRING },
          operator_whatsapp_msg: { type: Type.STRING },
          buyer_whatsapp_msg: { type: Type.STRING },
        },
        required: [
          'selected_buyer_id',
          'selected_operator_id',
          'reasoning_summary',
          'trade_off_note',
          'farmer_whatsapp_msg',
          'operator_whatsapp_msg',
          'buyer_whatsapp_msg',
        ],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as AutonomousDispatchOutput;
}

function withDispatchModelTrace(
  result: ClusterResult,
  modelUsed: string,
  nearestSummary: string
): ClusterResult {
  const now = formatTraceTimestamp();
  return {
    ...result,
    dispatchModelUsed: modelUsed,
    hotspotProximitySummary: nearestSummary,
    agentTrace: result.agentTrace.map((s) =>
      s.id === 'trace-econ' || s.id === 'trace-dispatch'
        ? { ...s, modelBadge: modelUsed, timestamp: now }
        : s
    ),
  };
}

async function runCall2WithClient(
  ai: GoogleGenAI,
  prompt: string
): Promise<{
  output: AutonomousDispatchOutput;
  modelUsed: string;
  rateLimitFallbackUsed: boolean;
  notice: string | null;
}> {
  const primaryModel = 'gemini-4-hydrogen';
  try {
    const output = await invokeCall2Model(ai, primaryModel, prompt);
    return { output, modelUsed: primaryModel, rateLimitFallbackUsed: false, notice: null };
  } catch (err: unknown) {
    if (isTransientOverloadOrRateLimit(err) || isModelNotFoundError(err)) {
      const rateLimitFallbackUsed = isTransientOverloadOrRateLimit(err);
      const fallbackModel = 'gemini-3.5-flash-lite';
      try {
        const output = await invokeCall2Model(ai, fallbackModel, prompt);
        return {
          output,
          modelUsed: fallbackModel,
          rateLimitFallbackUsed,
          notice: rateLimitFallbackUsed
            ? `Call 2 switched from gemini-4-hydrogen to ${fallbackModel} due to ${formatReadableError(err)}.`
            : null,
        };
      } catch (retryErr: unknown) {
        if (isModelNotFoundError(retryErr) || isTransientOverloadOrRateLimit(retryErr)) {
          const secondFallback = 'gemini-3.1-flash-lite';
          const output = await invokeCall2Model(ai, secondFallback, prompt);
          return {
            output,
            modelUsed: secondFallback,
            rateLimitFallbackUsed: true,
            notice: `Call 2 switched to ${secondFallback} due to ${formatReadableError(err)}.`,
          };
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

async function runCall2AutonomousDispatch(params: {
  result: ClusterResult;
  farms: FarmRequest[];
  operators: SystemState['operators'];
  buyers: SystemState['buyers'];
  hotspots: SystemState['hotspots'];
  safeOfflineFallback: boolean;
}): Promise<{
  result: ClusterResult;
  modelUsed: string;
  rateLimitFallbackUsed: boolean;
  notice: string | null;
}> {
  const { result, farms, operators, buyers, hotspots, safeOfflineFallback } = params;
  if (!result.unlocked || !result.winner || !result.centroid) {
    return {
      result,
      modelUsed: 'standby-skipped',
      rateLimitFallbackUsed: false,
      notice: null,
    };
  }

  const proximities = computeHotspotProximity(result.centroid.lat, result.centroid.lng, hotspots);
  const nearestSummary = proximities
    .slice(0, 2)
    .map((h) => `${h.label} (${h.distanceKm} km, ${h.severity.toUpperCase()}, ${h.frpMw} MW)`)
    .join('; ');

  if (safeOfflineFallback) {
    return {
      result: withDispatchModelTrace(result, 'Deterministic Fallback', nearestSummary),
      modelUsed: 'deterministic-offline',
      rateLimitFallbackUsed: false,
      notice: null,
    };
  }

  const clients = getGeminiClients();
  if (clients.length === 0) {
    return {
      result: withDispatchModelTrace(result, 'Deterministic Fallback', nearestSummary),
      modelUsed: 'deterministic-offline',
      rateLimitFallbackUsed: false,
      notice: null,
    };
  }

  const clusteredFarms = farms.filter((f) => result.clusteredFarmIds.includes(f.id));
  const prompt = `Cluster Unlocked! Evaluate and generate the autonomous dispatch decision.

CLUSTER METRICS:
- Cluster ID: ${result.clusterId}
- Farms (${clusteredFarms.length}): ${clusteredFarms.map((f) => `${f.id} ${f.farmerName} (${f.village}, ${f.acres} ac / ${f.tonnes}t, ${f.daysToSowing}d to sowing)`).join('; ')}
- Total Acres: ${result.totalAcres}
- Total Tonnes: ${result.totalTonnes}t (threshold >= 25.0t MET)
- Farmer Cost: PKR 0
- Burning Fine Avoided: PKR ${result.burningFineAvoidedPkr.toLocaleString()} (PKR 15,000/acre)
- CO2 Prevented: ${result.co2PreventedTonnes}t
- Nearby Fire Hotspots: ${nearestSummary}

BUYER & OPERATOR PAIR OPTIONS (pre-calculated deterministic math):
${result.evaluations
  .map(
    (ev) =>
      `- ${ev.operatorId} (${ev.operatorName}) + ${ev.buyerId} (${ev.buyerName}): eligible=${ev.eligible}${ev.rejectionReason ? ` [REJECTED: ${ev.rejectionReason}]` : ''}, totalDistKm=${ev.totalDistKm}, revenuePkr=${ev.revenuePkr}, balingCostPkr=${ev.balingCostPkr}, transportCostPkr=${ev.transportCostPkr}, netSurplusPkr=${ev.netSurplusPkr}, coalSavingsPct=${ev.buyerCoalSavingsPct}%, etaMinutes=${ev.etaMinutes}`
  )
  .join('\n')}

REQUIREMENTS:
1. Select the highest-net-surplus ELIGIBLE pair (never pick BUY-3 Brick Kiln).
2. In reasoning_summary and trade_off_note, explicitly explain why BUY-3 Brick Kiln (Sheikhupura Zig-Zag Kiln #19 @ PKR 8,200/t) was skipped in favor of the Bio-Coal Pellet Hub or Paper Mill due to high-silica raw rice straw limits.
3. Keep farmer cost strictly PKR 0.
4. Write warm, natural, respectful Roman Urdu WhatsApp messages for the farmer and baler driver (include exact ETA, tonnage, PKR 0 cost, buyer gate, and payout), plus a concise factory gate confirmation for the buyer.`;

  const startedAt = Date.now();
  let lastError: unknown = null;

  for (let i = 0; i < clients.length; i++) {
    const entry = clients[i];
    try {
      const outcome = await runCall2WithClient(entry.client, prompt);
      const updated = applyAgentDispatchOverrides(
        result,
        operators,
        buyers,
        outcome.output,
        outcome.modelUsed,
        Math.max(20, Date.now() - startedAt),
        nearestSummary
      );
      return {
        result: updated,
        modelUsed: outcome.modelUsed,
        rateLimitFallbackUsed: outcome.rateLimitFallbackUsed,
        notice: outcome.notice,
      };
    } catch (err: unknown) {
      lastError = err;
      const canTryBackup =
        i < clients.length - 1 &&
        (isTransientOverloadOrRateLimit(err) || isAuthOrKeyError(err) || isModelNotFoundError(err));
      if (!canTryBackup) {
        break;
      }
    }
  }

  return {
    result: withDispatchModelTrace(result, 'Deterministic Fallback', nearestSummary),
    modelUsed: 'deterministic-fallback',
    rateLimitFallbackUsed: isTransientOverloadOrRateLimit(lastError),
    notice: `Call 2 switched to deterministic fallback (${formatReadableError(lastError)}).`,
  };
}

function makeRunningTrace(
  baseTrace: AgentTraceStep[],
  activeId: string,
  summaryOverride?: string,
  modelBadgeOverride?: string
): AgentTraceStep[] {
  const now = formatTraceTimestamp();
  return baseTrace.map((step) =>
    step.id === activeId
      ? {
          ...step,
          status: 'running',
          summary: summaryOverride || step.summary,
          modelBadge: modelBadgeOverride || step.modelBadge,
          timestamp: now,
        }
      : step
  );
}

interface StatelessRequestSnapshot {
  waitingFarms: FarmRequest[];
  operators: Operator[];
  buyers: Buyer[];
  activePin: VillagePin;
  isRelocatedZone: boolean;
  messages: WhatsAppMessage[];
  lastParserMode: SystemState['lastParserMode'];
}

export function extractStatelessSnapshot(body: Record<string, unknown>): StatelessRequestSnapshot {
  const rawFarms = parseJsonOrValue(body.waitingFarms ?? body.farms);
  const waitingFarms =
    rawFarms === undefined
      ? SEED_FARMS.map((f) => ({ ...f }))
      : sanitizeFarmList(rawFarms);

  const operators = sanitizeOperators(parseJsonOrValue(body.operators));
  const buyers = sanitizeBuyers(parseJsonOrValue(body.buyers));
  const activePin = sanitizeActivePin(body);
  const isRelocatedZone =
    body.isRelocatedZone === true || body.isRelocatedZone === 'true';
  const messages = sanitizeMessages(parseJsonOrValue(body.messages), INITIAL_MESSAGES);
  const lastParserMode = sanitizeParserMode(body.lastParserMode);

  return {
    waitingFarms,
    operators,
    buyers,
    activePin,
    isRelocatedZone,
    messages,
    lastParserMode,
  };
}

async function processIntakeAndDispatch(
  req: Request,
  res: Response,
  streamMode: boolean
): Promise<void> {
  const sendEvent = (payload: Record<string, unknown>) => {
    if (streamMode && !res.writableEnded) {
      res.write(`${JSON.stringify(payload)}\n`);
    }
  };

  if (streamMode) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.flushHeaders?.();
  }

  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const file = req.file;

    let snapshot: StatelessRequestSnapshot;
    try {
      snapshot = extractStatelessSnapshot(body);
    } catch (snapshotErr: unknown) {
      const errJson = {
        error: snapshotErr instanceof Error ? snapshotErr.message : 'Invalid stateless request snapshot.',
      };
      if (streamMode) {
        sendEvent({ type: 'error', ...errJson });
        res.end();
      } else {
        res.status(400).json(errJson);
      }
      return;
    }

    const rawPresetKey = typeof body.presetKey === 'string' ? body.presetKey : undefined;
    const presetKey =
      rawPresetKey && rawPresetKey in PRESET_REQUESTS
        ? (rawPresetKey as keyof typeof PRESET_REQUESTS)
        : undefined;

    const safeOfflineFallback =
      body.safeOfflineFallback === true || body.safeOfflineFallback === 'true';

    const fallbackPin = {
      label: snapshot.activePin.label,
      lat: snapshot.activePin.lat,
      lng: snapshot.activePin.lng,
    };
    const textHint =
      typeof body.textHint === 'string'
        ? body.textHint.slice(0, 500)
        : typeof body.text === 'string'
          ? body.text.slice(0, 500)
          : undefined;
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : undefined;
    const mimeType =
      file?.mimetype || (typeof body.mimeType === 'string' ? body.mimeType : undefined);

    if (audioBase64 && Buffer.byteLength(audioBase64, 'utf8') > 5_200_000) {
      const errJson = { error: 'Audio payload exceeds 3.8 MB limit.' };
      if (streamMode) {
        sendEvent({ type: 'error', ...errJson });
        res.end();
      } else {
        res.status(413).json(errJson);
      }
      return;
    }

    if (!file && !audioBase64 && !presetKey && (!textHint || !textHint.trim())) {
      const errJson = { error: 'Provide an audio recording, presetKey, or text message.' };
      if (streamMode) {
        sendEvent({ type: 'error', ...errJson });
        res.end();
      } else {
        res.status(400).json(errJson);
      }
      return;
    }

    // Stream Step 1: Call 1 Running
    if (streamMode) {
      const baseEval = evaluateLogistics(
        snapshot.waitingFarms,
        snapshot.operators,
        snapshot.buyers,
        snapshot.waitingFarms[0],
        snapshot.lastParserMode
      );
      const initialRunning = makeRunningTrace(
        baseEval.result.agentTrace,
        'trace-intake',
        safeOfflineFallback
          ? 'Running deterministic local intake parser...'
          : 'Transcribing & extracting farmer intake...',
        safeOfflineFallback ? 'Deterministic Fallback' : 'gemini-3.5-flash-lite'
      );
      sendEvent({ type: 'stage', agentTrace: initialRunning });
    }

    const call1 = await runCall1FieldVoiceIntake({
      audioBuffer: file?.buffer,
      audioBase64,
      mimeType,
      textHint,
      presetKey,
      fallbackPin,
      isRelocatedZone: snapshot.isRelocatedZone,
      safeOfflineFallback,
    });

    const newFarm: FarmRequest = {
      id: `F-${104 + Math.max(0, snapshot.waitingFarms.length - SEED_FARMS.length)}`,
      farmerName: call1.farmerName,
      village: call1.village,
      lat: call1.lat,
      lng: call1.lng,
      acres: call1.acres,
      tonnes: acresToTonnes(call1.acres),
      daysToSowing: call1.daysToSowing,
      status: 'waiting',
      createdAt: formatNowTime(),
      transcript: call1.transcript,
      cropType: call1.cropType,
      urgencyLevel: call1.urgencyLevel,
      isUserSubmitted: true,
    };

    const nextFarms = [...snapshot.waitingFarms, newFarm];
    const prelimMode: SystemState['lastParserMode'] =
      call1.mode === 'gemini'
        ? 'gemini-hybrid'
        : call1.mode === 'rate-limit-fallback'
          ? 'gemini-rate-limit-fallback'
          : call1.mode;

    const { updatedFarms, result: prelimResult } = evaluateLogistics(
      nextFarms,
      snapshot.operators,
      snapshot.buyers,
      newFarm,
      prelimMode,
      call1.modelUsed === 'deterministic-fallback' ? 'Deterministic Fallback' : call1.modelUsed
    );

    // Update Call 1 duration accurately
    prelimResult.agentTrace = prelimResult.agentTrace.map((s) =>
      s.id === 'trace-intake' ? { ...s, durationMs: call1.durationMs } : s
    );

    let finalResult = prelimResult;
    let finalMode: SystemState['lastParserMode'] = prelimMode;
    const notices: string[] = [];
    if (call1.notice) notices.push(call1.notice);

    if (prelimResult.unlocked) {
      if (streamMode) {
        const call2Running = makeRunningTrace(
          prelimResult.agentTrace,
          'trace-econ',
          safeOfflineFallback
            ? 'Running deterministic dispatch & Roman Urdu card generator...'
            : 'Evaluating buyer specs, hotspot risk & writing Roman Urdu dispatches...',
          safeOfflineFallback ? 'Deterministic Fallback' : 'gemini-4-hydrogen'
        );
        sendEvent({ type: 'stage', agentTrace: call2Running });
      }

      const call2 = await runCall2AutonomousDispatch({
        result: prelimResult,
        farms: updatedFarms,
        operators: snapshot.operators,
        buyers: snapshot.buyers,
        hotspots: SEED_HOTSPOTS,
        safeOfflineFallback,
      });

      finalResult = call2.result;
      if (call2.rateLimitFallbackUsed) {
        finalMode = 'gemini-rate-limit-fallback';
      } else if (call1.mode === 'gemini' && call2.modelUsed.startsWith('gemini-')) {
        finalMode = 'gemini-hybrid';
      }
      if (call2.notice) notices.push(call2.notice);
    }

    const nextState: SystemState = {
      farms: updatedFarms,
      operators: snapshot.operators,
      buyers: snapshot.buyers,
      hotspots: SEED_HOTSPOTS.map((h) => ({ ...h })),
      villagePins: VILLAGE_PINS.map((v) => ({ ...v })),
      activePin: snapshot.activePin,
      isRelocatedZone: snapshot.isRelocatedZone,
      activeCluster: finalResult,
      messages: [...snapshot.messages, ...buildMessagesForSubmission(newFarm, finalResult)],
      lastParserMode: finalMode,
      fallbackNotice: notices.length > 0 ? notices.join(' ') : null,
      lastUpdatedAt: new Date().toISOString(),
    };

    if (streamMode) {
      sendEvent({ type: 'done', state: nextState });
      res.end();
    } else {
      res.json(nextState);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Intake and dispatch failed';
    if (streamMode) {
      sendEvent({ type: 'error', error: message });
      res.end();
    } else {
      res.status(500).json({ error: message });
    }
  }
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: MAX_JSON_BODY_LIMIT }));

  app.get('/api/health', (_req, res) => {
    const clients = getGeminiClients();
    res.json({
      ok: true,
      stateless: true,
      geminiConfigured: clients.some((c) => c.source === 'primary'),
      backupKeyConfigured: clients.some((c) => c.source === 'backup'),
    });
  });

  app.get('/api/state', (_req, res) => {
    res.json(createInitialState());
  });

  app.post('/api/reset', (_req, res) => {
    res.json(createInitialState({ clearMessages: true }));
  });

  app.post('/api/relocate', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const lat = sanitizeNumber(body.lat, -85, 85, NaN);
    const lng = sanitizeNumber(body.lng, -180, 180, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng coordinates are required.' });
      return;
    }

    let snapshot: StatelessRequestSnapshot;
    try {
      snapshot = extractStatelessSnapshot(body);
    } catch (snapshotErr: unknown) {
      res.status(400).json({
        error: snapshotErr instanceof Error ? snapshotErr.message : 'Invalid state payload.',
      });
      return;
    }

    const rawSource = body.source;
    const source: 'gps' | 'map' | 'preset-pin' =
      rawSource === 'gps' || rawSource === 'preset-pin' ? rawSource : 'map';

    const rawLabel = typeof body.label === 'string' ? body.label.trim().slice(0, 60) : '';
    const defaultLabel =
      source === 'gps'
        ? `Live GPS (${lat.toFixed(3)}, ${lng.toFixed(3)})`
        : `Map Pin (${lat.toFixed(3)}, ${lng.toFixed(3)})`;
    const label = rawLabel || defaultLabel;

    const newPin: VillagePin = {
      id:
        source === 'gps'
          ? 'PIN-GPS-LIVE'
          : source === 'preset-pin' && typeof body.pinId === 'string'
            ? body.pinId.slice(0, 40)
            : 'PIN-MAP-TAP',
      label,
      sublabel: `${lat.toFixed(4)} N, ${lng.toFixed(4)} E`,
      lat,
      lng,
    };

    const relocateNeeded = shouldRelocateForPin(lat, lng, source);

    if (relocateNeeded) {
      const relocated = buildRelocatedEntities(
        lat,
        lng,
        label,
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

      const zoneMsg: WhatsAppMessage = {
        id: `MSG-LOC-${Date.now()}`,
        sender: 'system',
        title: source === 'gps' ? 'Live GPS Zone Synced' : 'Map Zone Relocated',
        body: `${label} ke 3–6 km ke andar 3 neighbor farms (20.8t), 1 baler aur 1 bio-coal buyer shift kar diye gaye hain. Ab 1 mazeed darkhwast par 25.0t pickup shuru hoga.`,
        timestamp: formatNowTime(),
        meta: `${lat.toFixed(4)}, ${lng.toFixed(4)} · 4.2t mazeed darkaar`,
      };

      const nextState: SystemState = {
        farms: updatedFarms,
        operators: relocated.operators,
        buyers: relocated.buyers,
        hotspots: SEED_HOTSPOTS.map((h) => ({ ...h })),
        villagePins: VILLAGE_PINS.map((v) => ({ ...v })),
        activePin: newPin,
        isRelocatedZone: true,
        activeCluster: result,
        messages: [...INITIAL_MESSAGES.map((m) => ({ ...m })), zoneMsg],
        lastParserMode: 'initial',
        fallbackNotice: null,
        lastUpdatedAt: new Date().toISOString(),
      };
      res.json(nextState);
      return;
    }

    const baseFarms = snapshot.isRelocatedZone
      ? SEED_FARMS.map((f) => ({ ...f }))
      : snapshot.waitingFarms;
    const baseOperators = snapshot.isRelocatedZone
      ? SEED_OPERATORS.map((o) => ({ ...o }))
      : snapshot.operators;
    const baseBuyers = snapshot.isRelocatedZone
      ? SEED_BUYERS.map((b) => ({ ...b }))
      : snapshot.buyers;
    const baseMessages = snapshot.isRelocatedZone
      ? INITIAL_MESSAGES.map((m) => ({ ...m }))
      : snapshot.messages;

    const anchor = baseFarms.find((f) => f.isUserSubmitted) ?? baseFarms[0];
    const { updatedFarms, result } = evaluateLogistics(
      baseFarms,
      baseOperators,
      baseBuyers,
      anchor,
      snapshot.isRelocatedZone ? 'initial' : snapshot.lastParserMode
    );

    const nextState: SystemState = {
      farms: updatedFarms,
      operators: baseOperators,
      buyers: baseBuyers,
      hotspots: SEED_HOTSPOTS.map((h) => ({ ...h })),
      villagePins: VILLAGE_PINS.map((v) => ({ ...v })),
      activePin: newPin,
      isRelocatedZone: false,
      activeCluster: result,
      messages: baseMessages,
      lastParserMode: snapshot.isRelocatedZone ? 'initial' : snapshot.lastParserMode,
      fallbackNotice: null,
      lastUpdatedAt: new Date().toISOString(),
    };
    res.json(nextState);
  });

  // Primary 2-Call Hybrid Agent Endpoint (supports multipart audio upload OR JSON preset/text)
  app.post('/api/intake-and-dispatch', async (req, res) => {
    try {
      await handleOptionalAudioUpload(req, res);
    } catch (uploadErr: unknown) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Invalid audio upload';
      const isTooLarge =
        typeof (uploadErr as { code?: string })?.code === 'string' &&
        (uploadErr as { code?: string }).code === 'LIMIT_FILE_SIZE';
      res.status(isTooLarge ? 413 : 400).json({
        error: isTooLarge ? 'Audio upload exceeds 3.8 MB limit.' : msg,
      });
      return;
    }

    const streamMode = req.query.stream === '1';
    await processIntakeAndDispatch(req, res, streamMode);
  });

  // Legacy aliases routed cleanly through the same stateless 2-Call Hybrid Agent pipeline
  app.post('/api/preset', async (req, res) => {
    await processIntakeAndDispatch(req, res, false);
  });

  app.post('/api/voice-request', async (req, res) => {
    try {
      await handleOptionalAudioUpload(req, res);
    } catch (uploadErr: unknown) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Invalid audio upload';
      res.status(400).json({ error: msg });
      return;
    }
    await processIntakeAndDispatch(req, res, false);
  });

  // JSON 404 for unknown /api/* routes so Vercel / SPA fallback never masks API typos
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
