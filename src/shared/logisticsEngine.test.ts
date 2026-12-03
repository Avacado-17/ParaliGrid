import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acresToTonnes,
  applyAgentDispatchOverrides,
  buildRelocatedEntities,
  CLUSTER_THRESHOLD_TONNES,
  computeHotspotProximity,
  evaluateLogistics,
  haversineKm,
  offsetLatLng,
  orderPolygonPoints,
  parseRomanOrUrduFallback,
  shouldRelocateForPin,
  verifyAndSettleCluster,
} from './logisticsEngine';
import {
  INITIAL_MESSAGES,
  SEED_BUYERS,
  SEED_FARMS,
  SEED_HOTSPOTS,
  SEED_OPERATORS,
  VILLAGE_PINS,
} from './seedData';
import type { FarmRequest, SystemState } from './types';

test('seeded farms sum to 13 acres and 20.8 tonnes below 25t threshold', () => {
  const { result } = evaluateLogistics(SEED_FARMS, SEED_OPERATORS, SEED_BUYERS);
  assert.equal(result.totalAcres, 13);
  assert.equal(result.totalTonnes, 20.8);
  assert.equal(result.unlocked, false);
  assert.equal(result.tonnesNeeded, 4.2);
  assert.equal(result.winner, null);
});

test('adding Muridke 4 acres unlocks 25t cluster and selects Malik Agro + KSK Bio-Coal', () => {
  const newFarm: FarmRequest = {
    id: 'F-104',
    farmerName: 'Muhammad Bilal',
    village: 'Muridke East',
    lat: 31.8005,
    lng: 74.2580,
    acres: 4,
    tonnes: acresToTonnes(4),
    daysToSowing: 2,
    status: 'waiting',
    createdAt: '09:15 AM',
  };

  const { updatedFarms, result } = evaluateLogistics(
    [...SEED_FARMS, newFarm],
    SEED_OPERATORS,
    SEED_BUYERS,
    newFarm,
    'preset'
  );

  assert.equal(result.totalAcres, 17);
  assert.equal(result.totalTonnes, 27.2);
  assert.equal(result.unlocked, true);
  assert.ok(result.totalTonnes >= CLUSTER_THRESHOLD_TONNES);
  assert.equal(updatedFarms.every((f) => f.status === 'clustered'), true);

  // BUY-3 must be rejected because accepts_raw_rice_straw is false
  const buy3Evals = result.evaluations.filter((e) => e.buyerId === 'BUY-3');
  assert.equal(buy3Evals.length, 2);
  assert.equal(buy3Evals.every((e) => !e.eligible && e.rejectionReason !== null), true);

  // Winner must be OP-1 -> BUY-1
  assert.ok(result.winner);
  assert.equal(result.winner.operatorId, 'OP-1');
  assert.equal(result.winner.buyerId, 'BUY-1');
  assert.equal(result.farmerCostPkr, 0);
  assert.equal(result.burningFineAvoidedPkr, 17 * 15000);

  // Verify exact transport cost formula: (op_dist + haul_dist) * 650 + total_tonnes * 300
  const expectedTransport =
    Math.round((result.winner.opDistKm + result.winner.haulDistKm) * 650) +
    Math.round(result.totalTonnes * 300);
  assert.equal(result.winner.transportCostPkr, expectedTransport);
  assert.equal(
    result.winner.netSurplusPkr,
    result.winner.revenuePkr - result.winner.balingCostPkr - result.winner.transportCostPkr
  );
});

test('far farm (> 8 km) does not merge with Muridke cluster', () => {
  const farFarm: FarmRequest = {
    id: 'F-999',
    farmerName: 'Farooq Sheikhupura',
    village: 'Sheikhupura East',
    lat: 31.7205,
    lng: 74.0350,
    acres: 5,
    tonnes: acresToTonnes(5),
    daysToSowing: 2,
    status: 'waiting',
    createdAt: '09:20 AM',
  };

  const distToF101 = haversineKm(farFarm.lat, farFarm.lng, SEED_FARMS[0].lat, SEED_FARMS[0].lng);
  assert.ok(distToF101 > 8.0);

  const { result } = evaluateLogistics(
    [...SEED_FARMS, farFarm],
    SEED_OPERATORS,
    SEED_BUYERS,
    farFarm,
    'offline-fallback'
  );

  assert.equal(result.clusteredFarmIds.length, 1);
  assert.equal(result.totalTonnes, 8.0);
  assert.equal(result.unlocked, false);
});

test('offline fallback parser extracts village, acres, and days', () => {
  const parsed = parseRomanOrUrduFallback('KSK mein 5 acre parali hai, 3 din mein bijai karni hai', {
    label: 'Muridke Chowk',
    lat: 31.8005,
    lng: 74.2580,
  });
  assert.equal(parsed.village, 'Kala Shah Kaku (KSK)');
  assert.equal(parsed.acres, 5);
  assert.equal(parsed.daysToSowing, 3);
});


test('offsetLatLng places coordinates at exact geodesic distance across Pakistan latitudes', () => {
  const multan = { lat: 30.1575, lng: 71.5249 };
  const shifted = offsetLatLng(multan.lat, multan.lng, 4.5, 135);
  const measured = haversineKm(multan.lat, multan.lng, shifted.lat, shifted.lng);
  assert.ok(measured >= 4.45 && measured <= 4.55, `Expected ~4.5km, got ${measured}`);
});

test('shouldRelocateForPin triggers for Live GPS or distant (>10 km) locations', () => {
  // Near Muridke (<10 km) via map tap should NOT relocate
  assert.equal(shouldRelocateForPin(31.78, 74.25, 'map'), false);
  // Near Muridke via live GPS SHOULD relocate around user GPS
  assert.equal(shouldRelocateForPin(31.78, 74.25, 'gps'), true);
  // Distant city (Karachi) via map tap SHOULD relocate
  assert.equal(shouldRelocateForPin(24.8607, 67.0011, 'map'), true);
});

test('buildRelocatedEntities relocates 3 farms, 1 baler, and 1 buyer within 3-6 km and unlocks 25t cluster anywhere', () => {
  const sukkur = { lat: 27.7052, lng: 68.8574 };
  const relocated = buildRelocatedEntities(
    sukkur.lat,
    sukkur.lng,
    'Live GPS Sukkur',
    SEED_FARMS,
    SEED_OPERATORS,
    SEED_BUYERS
  );

  assert.equal(relocated.farms.length, 3);
  for (const farm of relocated.farms) {
    const dist = haversineKm(sukkur.lat, sukkur.lng, farm.lat, farm.lng);
    assert.ok(dist >= 3.0 && dist <= 6.0, `Farm ${farm.id} dist ${dist}km outside 3-6km`);
  }

  const op1Dist = haversineKm(sukkur.lat, sukkur.lng, relocated.operators[0].lat, relocated.operators[0].lng);
  assert.ok(op1Dist >= 3.0 && op1Dist <= 6.0, `Baler OP-1 dist ${op1Dist}km outside 3-6km`);

  const buy1Dist = haversineKm(sukkur.lat, sukkur.lng, relocated.buyers[0].lat, relocated.buyers[0].lng);
  assert.ok(buy1Dist >= 3.0 && buy1Dist <= 6.0, `Buyer BUY-1 dist ${buy1Dist}km outside 3-6km`);

  // Submitting 4 acres at Sukkur pin should group all 4 farms -> 27.2t and dispatch OP-1 -> BUY-1
  const newFarm: FarmRequest = {
    id: 'F-104',
    farmerName: 'Kissan Sukkur',
    village: 'Live GPS Sukkur',
    lat: sukkur.lat,
    lng: sukkur.lng,
    acres: 4,
    tonnes: acresToTonnes(4),
    daysToSowing: 2,
    status: 'waiting',
    createdAt: '10:00 AM',
  };

  const { result } = evaluateLogistics(
    [...relocated.farms, newFarm],
    relocated.operators,
    relocated.buyers,
    newFarm,
    'offline-fallback'
  );

  assert.equal(result.unlocked, true);
  assert.equal(result.totalTonnes, 27.2);
  assert.ok(result.winner);
  assert.equal(result.winner.operatorId, 'OP-1');
  assert.equal(result.winner.buyerId, 'BUY-1');
  assert.ok(result.winner.totalDistKm < 15, `Expected local haul <15km, got ${result.winner.totalDistKm}`);
});


test('computeHotspotProximity sorts fire hotspots nearest-first and applyAgentDispatchOverrides guards against BUY-3', () => {
  const proximities = computeHotspotProximity(31.8005, 74.2580, SEED_HOTSPOTS);
  assert.equal(proximities.length, SEED_HOTSPOTS.length);
  assert.ok(proximities[0].distanceKm <= proximities[1].distanceKm);

  const newFarm: FarmRequest = {
    id: 'F-104',
    farmerName: 'Muhammad Bilal',
    village: 'Muridke East',
    lat: 31.8005,
    lng: 74.2580,
    acres: 4,
    tonnes: acresToTonnes(4),
    daysToSowing: 2,
    status: 'waiting',
    createdAt: '09:15 AM',
  };

  const { result } = evaluateLogistics(
    [...SEED_FARMS, newFarm],
    SEED_OPERATORS,
    SEED_BUYERS,
    newFarm,
    'gemini-hybrid'
  );

  // Even if Call 2 model tried to pick ineligible BUY-3, override guard must preserve OP-1 -> BUY-1
  const overridden = applyAgentDispatchOverrides(
    result,
    SEED_OPERATORS,
    SEED_BUYERS,
    {
      selected_buyer_id: 'BUY-3',
      selected_operator_id: 'OP-1',
      reasoning_summary: 'Skipped Brick Kiln BUY-3 due to silica limit; chose KSK Bio-Coal Hub.',
      trade_off_note: 'Bio-Coal Hub gives highest valid surplus.',
      farmer_whatsapp_msg: 'Salam Bilal bhai! Baler 22 min mein pohanch raha hai, PKR 0 fee.',
      operator_whatsapp_msg: 'Ustad Akram, 27.2t load KSK Bio-Coal Gate 2 utarein.',
      buyer_whatsapp_msg: 'KSK Gate Pass: 27.2t straw inbound, 44% coal savings.',
    },
    'gemini-4-hydrogen',
    420,
    `${proximities[0].label} (${proximities[0].distanceKm} km)`
  );

  assert.equal(overridden.winner?.buyerId, 'BUY-1');
  assert.equal(overridden.winner?.operatorId, 'OP-1');
  assert.equal(overridden.dispatchCards.farmer.message.includes('Salam Bilal bhai!'), true);
  assert.equal(overridden.reasoningSummary?.includes('BUY-3'), true);
  assert.equal(overridden.dispatchModelUsed, 'gemini-4-hydrogen');

  const intakeStep = overridden.agentTrace.find((s) => s.id === 'trace-intake');
  const clusterStep = overridden.agentTrace.find((s) => s.id === 'trace-cluster');
  const specStep = overridden.agentTrace.find((s) => s.id === 'trace-spec');
  const econStep = overridden.agentTrace.find((s) => s.id === 'trace-econ');
  assert.equal(intakeStep?.modelBadge, 'gemini-3.5-flash-lite');
  assert.equal(clusterStep?.modelBadge, 'Deterministic Geo-Tool');
  assert.equal(specStep?.modelBadge, 'Deterministic Geo-Tool');
  assert.equal(econStep?.modelBadge, 'gemini-4-hydrogen');
  assert.ok(Boolean(econStep?.timestamp));
});


test('orderPolygonPoints sorts clustered coordinates clockwise around centroid without crossing', () => {
  const unsorted = [
    { id: 'SW', lat: 31.70, lng: 74.20 },
    { id: 'NE', lat: 31.80, lng: 74.30 },
    { id: 'NW', lat: 31.80, lng: 74.20 },
    { id: 'SE', lat: 31.70, lng: 74.30 },
  ];
  const ordered = orderPolygonPoints(unsorted);
  // Angles from center (31.75, 74.25): SW (-135deg), SE (-45deg), NE (+45deg), NW (+135deg)
  assert.deepEqual(
    ordered.map((p) => p.id),
    ['SW', 'SE', 'NE', 'NW']
  );
});

test('verifyAndSettleCluster computes weighbridge receipt, Easypaisa/JazzCash payout, buyer invoice, and farmer rebate only after dispatch', () => {
  const pendingEval = evaluateLogistics(SEED_FARMS, SEED_OPERATORS, SEED_BUYERS);
  const queuedState: SystemState = {
    farms: pendingEval.updatedFarms,
    operators: SEED_OPERATORS,
    buyers: SEED_BUYERS,
    hotspots: SEED_HOTSPOTS,
    villagePins: VILLAGE_PINS,
    activePin: VILLAGE_PINS[0],
    isRelocatedZone: false,
    activeCluster: pendingEval.result,
    messages: INITIAL_MESSAGES,
    lastParserMode: 'initial',
    lastUpdatedAt: new Date().toISOString(),
  };

  // Must remain unverified when < 25t
  const ignored = verifyAndSettleCluster(queuedState, { captureMethod: 'simulated_capture' });
  assert.equal(ignored.activeCluster.verification ?? null, null);

  const fourthFarm: FarmRequest = {
    id: 'F-104',
    farmerName: 'Muhammad Bilal',
    village: 'Muridke East',
    lat: 31.8005,
    lng: 74.2580,
    acres: 4,
    tonnes: acresToTonnes(4),
    daysToSowing: 2,
    status: 'waiting',
    createdAt: '09:15 AM',
  };
  const unlockedEval = evaluateLogistics(
    [...SEED_FARMS, fourthFarm],
    SEED_OPERATORS,
    SEED_BUYERS,
    fourthFarm,
    'gemini-hybrid'
  );
  const unlockedState: SystemState = {
    ...queuedState,
    farms: unlockedEval.updatedFarms,
    activeCluster: unlockedEval.result,
    lastParserMode: 'gemini-hybrid',
  };

  const settled = verifyAndSettleCluster(unlockedState, {
    captureMethod: 'simulated_capture',
    now: new Date('2026-12-03T10:30:00Z'),
  });

  const receipt = settled.activeCluster.verification;
  assert.ok(receipt);
  assert.equal(receipt.status, 'verified_settled');
  assert.equal(receipt.verifiedWeightTonnes, 27.2);
  assert.equal(receipt.verifiedAcres, 17);
  assert.equal(
    receipt.operatorPayoutPkr,
    unlockedEval.result.winner!.balingCostPkr + unlockedEval.result.winner!.transportCostPkr
  );
  assert.equal(receipt.payoutChannel, 'Easypaisa / JazzCash Business');
  assert.equal(receipt.buyerInvoicePkr, unlockedEval.result.winner!.revenuePkr);
  assert.equal(receipt.buyerCoalSavingsPct, 44);
  assert.equal(receipt.farmerClearingFeePkr, 0);
  assert.equal(receipt.farmerRebatePerAcrePkr, 1500);
  assert.equal(receipt.farmerRebateTotalPkr, 17 * 1500);
  assert.equal(receipt.burningFineAvoidedTotalPkr, 17 * 15000);

  const traceStep5 = settled.activeCluster.agentTrace.find((s) => s.id === 'trace-verify');
  assert.ok(traceStep5);
  assert.equal(traceStep5.modelBadge, 'field-verify');
  assert.equal(traceStep5.summary.includes('Micro-Payouts Settled'), true);
});


