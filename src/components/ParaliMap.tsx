import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { MapPin, RotateCcw } from 'lucide-react';
import { orderPolygonPoints } from '../shared/logisticsEngine';
import type { SystemState } from '../shared/types';

interface ParaliMapProps {
  state: SystemState;
  isVisible?: boolean;
  testId?: string;
  compactLegend?: boolean;
  onMapTap?: (lat: number, lng: number) => void;
  onResetToPunjab?: () => void;
}

const DEFAULT_PUNJAB_CENTER: [number, number] = [31.765, 74.22];
const DEFAULT_PUNJAB_ZOOM = 11;

function makeFarmBadgeIcon(acres: number, clustered: boolean): L.DivIcon {
  const label = `${Number.isInteger(acres) ? acres : acres.toFixed(1)}a`;
  if (clustered) {
    return L.divIcon({
      className: 'parali-custom-marker',
      html: `<div style="display:flex;align-items:center;gap:3px;height:24px;padding:0 7px;border-radius:9999px;background:#FFFFFF;border:2px solid #0F3D2E;color:#0F3D2E;font-family:'Inter',system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;font-size:10px;font-weight:600;box-shadow:0 2px 6px rgba(15,61,46,0.18);white-space:nowrap;">
        <span style="width:6px;height:6px;border-radius:9999px;background:#10B981;display:inline-block;"></span>
        <span>${label}</span>
      </div>`,
      iconSize: [42, 24],
      iconAnchor: [21, 12],
      popupAnchor: [0, -14],
    });
  }

  return L.divIcon({
    className: 'parali-custom-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#D97706;border:2px solid #FFFFFF;color:#FFFFFF;font-family:'Inter',system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;font-size:10px;font-weight:600;box-shadow:0 2px 6px rgba(17,24,39,0.22);">
      ${label}
    </div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function makePillSvgBadge(
  svgHtml: string,
  borderColor: string,
  bgColor: string,
  textColor: string,
  shortTag?: string
): L.DivIcon {
  const width = shortTag ? 52 : 28;
  return L.divIcon({
    className: 'parali-custom-marker',
    html: `<div style="display:inline-flex;align-items:center;justify-content:center;gap:4px;height:26px;padding:0 ${
      shortTag ? '7px' : '6px'
    };border-radius:9999px;background:${bgColor};border:1.75px solid ${borderColor};color:${textColor};font-family:'Inter',system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;font-size:10px;font-weight:600;box-shadow:0 2px 6px rgba(17,24,39,0.14);white-space:nowrap;">
      ${svgHtml}
      ${shortTag ? `<span>${shortTag}</span>` : ''}
    </div>`,
    iconSize: [width, 26],
    iconAnchor: [width / 2, 13],
    popupAnchor: [0, -14],
  });
}

function makeFireRadarIcon(): L.DivIcon {
  return L.divIcon({
    className: 'parali-custom-marker',
    html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;">
      <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(220,38,38,0.14);border:1px solid rgba(220,38,38,0.38);"></span>
      <span style="position:relative;z-index:2;width:12px;height:12px;border-radius:9999px;background:#DC2626;border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(220,38,38,0.4);"></span>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

function makeActivePinIcon(): L.DivIcon {
  const pinSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="10" r="3"/><path d="M12 2a8 8 0 0 0-8 8c0 5.4 8 12 8 12s8-6.6 8-12a8 8 0 0 0-8-8Z"/></svg>`;
  return L.divIcon({
    className: 'parali-custom-marker',
    html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;">
      <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(15,61,46,0.14);border:1.5px solid rgba(15,61,46,0.45);"></span>
      <div style="position:relative;z-index:2;width:22px;height:22px;border-radius:9999px;background:#0F3D2E;border:2px solid #FFFFFF;color:#FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(15,61,46,0.3);">
        ${pinSvg}
      </div>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

export const ParaliMap: React.FC<ParaliMapProps> = ({
  state,
  isVisible = true,
  testId = 'parali-map',
  compactLegend = false,
  onMapTap,
  onResetToPunjab,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onMapTapRef = useRef(onMapTap);
  const lastViewKeyRef = useRef<string>('');
  const lastClusterViewKeyRef = useRef<string>('');

  useEffect(() => {
    onMapTapRef.current = onMapTap;
  }, [onMapTap]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: DEFAULT_PUNJAB_CENTER,
      zoom: DEFAULT_PUNJAB_ZOOM,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapTapRef.current?.(e.latlng.lat, e.latlng.lng);
    });

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (isVisible && mapRef.current) {
      const id = window.setTimeout(() => {
        mapRef.current?.invalidateSize({ animate: false });
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [isVisible]);

  // Smoothly animate camera for cluster unlocks, GPS/map relocations, and Reset Demo
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const { activePin, isRelocatedZone, activeCluster, farms, operators, buyers } = state;

    const clusterViewKey =
      activeCluster.unlocked && activeCluster.winner && activeCluster.centroid
        ? `unlocked:${activeCluster.clusterId}:${activeCluster.winner.pairId}:${activeCluster.clusteredFarmIds.join(',')}`
        : 'queued';

    if (lastClusterViewKeyRef.current !== clusterViewKey) {
      const prevClusterKey = lastClusterViewKeyRef.current;
      lastClusterViewKeyRef.current = clusterViewKey;

      if (activeCluster.unlocked && activeCluster.winner && activeCluster.centroid) {
        const clusteredFarms = farms.filter((f) => activeCluster.clusteredFarmIds.includes(f.id));
        const winnerOp = operators.find((o) => o.id === activeCluster.winner?.operatorId);
        const winnerBuyer = buyers.find((b) => b.id === activeCluster.winner?.buyerId);

        const boundPoints: [number, number][] = clusteredFarms.map((f) => [f.lat, f.lng]);
        boundPoints.push([activeCluster.centroid.lat, activeCluster.centroid.lng]);
        if (winnerOp) boundPoints.push([winnerOp.lat, winnerOp.lng]);
        if (winnerBuyer) boundPoints.push([winnerBuyer.lat, winnerBuyer.lng]);

        if (boundPoints.length >= 2) {
          const bounds = L.latLngBounds(boundPoints);
          const delayMs = prevClusterKey === '' ? 90 : 0;
          const timer = window.setTimeout(() => {
            map.invalidateSize({ animate: false });
            map.flyToBounds(bounds, {
              padding: [46, 46],
              maxZoom: 13,
              duration: 1.0,
            });
          }, delayMs);
          lastViewKeyRef.current = `${activePin.id}:${activePin.lat.toFixed(4)},${activePin.lng.toFixed(4)}:${isRelocatedZone}`;
          return () => window.clearTimeout(timer);
        }
      } else if (prevClusterKey.startsWith('unlocked:') && !isRelocatedZone) {
        map.flyTo(DEFAULT_PUNJAB_CENTER, DEFAULT_PUNJAB_ZOOM, { duration: 0.85 });
      }
    }

    const viewKey = `${activePin.id}:${activePin.lat.toFixed(4)},${activePin.lng.toFixed(4)}:${isRelocatedZone}`;
    if (lastViewKeyRef.current === viewKey) return;

    const isInitialLoad = lastViewKeyRef.current === '';
    lastViewKeyRef.current = viewKey;
    if (isInitialLoad && !isRelocatedZone && activePin.id === 'PIN-MURIDKE') {
      return;
    }

    if (isRelocatedZone) {
      map.flyTo([activePin.lat, activePin.lng], 12, { duration: 0.85 });
    } else if (activePin.id === 'PIN-MURIDKE') {
      map.flyTo(DEFAULT_PUNJAB_CENTER, DEFAULT_PUNJAB_ZOOM, { duration: 0.85 });
    } else if (activePin.id !== 'PIN-MAP-TAP') {
      map.panTo([activePin.lat, activePin.lng], { animate: true });
    }
  }, [state.activePin, state.isRelocatedZone, state.activeCluster, state.farms, state.operators, state.buyers]);

  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();

    const { farms, operators, buyers, hotspots, activeCluster, activePin, isRelocatedZone } = state;
    const clusteredFarms = farms.filter((f) => activeCluster.clusteredFarmIds.includes(f.id));
    const isVerified = Boolean(activeCluster.verification);

    // 1. Subtle 8 km catchment zone circle
    if (activeCluster.centroid) {
      L.circle([activeCluster.centroid.lat, activeCluster.centroid.lng], {
        radius: activeCluster.radiusKm * 1000,
        color: isVerified ? '#064E3B' : activeCluster.unlocked ? '#0F3D2E' : '#D97706',
        weight: isVerified ? 1.75 : 1.25,
        dashArray: isVerified ? undefined : '5 5',
        fillColor: isVerified ? '#059669' : activeCluster.unlocked ? '#10B981' : '#D97706',
        fillOpacity: isVerified ? 0.08 : 0.05,
        interactive: false,
      }).addTo(group);
    }

    // 1b. Clean cluster polygon: transitions to solid deeper emerald when Verified & Settled
    if (activeCluster.unlocked && clusteredFarms.length >= 3) {
      const ordered = orderPolygonPoints(clusteredFarms);
      L.polygon(
        ordered.map((f) => [f.lat, f.lng] as [number, number]),
        {
          color: isVerified ? '#064E3B' : '#0F3D2E',
          weight: isVerified ? 3 : 2,
          fillColor: isVerified ? '#059669' : '#10B981',
          fillOpacity: isVerified ? 0.36 : 0.12,
          interactive: false,
        }
      ).addTo(group);
    }

    // 1c. Verified Non-Burn Acreage badge over cluster centroid once settled
    if (isVerified && activeCluster.centroid) {
      const shieldCheckSvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#34D399" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>`;
      L.marker([activeCluster.centroid.lat, activeCluster.centroid.lng], {
        icon: L.divIcon({
          className: 'parali-custom-marker',
          html: `<div style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:9999px;background:#064E3B;border:2px solid #FFFFFF;color:#FFFFFF;font-family:'Inter',system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;font-size:10.5px;font-weight:700;box-shadow:0 4px 12px rgba(6,78,59,0.38);white-space:nowrap;">
            ${shieldCheckSvg}
            <span>Verified Non-Burn Acreage · ${activeCluster.totalAcres} ac</span>
          </div>`,
          iconSize: [204, 26],
          iconAnchor: [102, 50],
        }),
        zIndexOffset: 950,
        interactive: false,
      }).addTo(group);
    }

    // 2. Smooth dashed route polyline: Operator -> Cluster Center -> Selected Buyer + km tooltips
    if (activeCluster.unlocked && activeCluster.winner && activeCluster.centroid) {
      const winnerOp = operators.find((o) => o.id === activeCluster.winner?.operatorId);
      const winnerBuyer = buyers.find((b) => b.id === activeCluster.winner?.buyerId);
      const centroid = activeCluster.centroid;

      L.circleMarker([centroid.lat, centroid.lng], {
        radius: 5,
        color: '#FFFFFF',
        weight: 2,
        fillColor: isVerified ? '#064E3B' : '#0F3D2E',
        fillOpacity: 1,
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.4"><strong>Cluster Center (${activeCluster.clusterId})</strong><br/>${clusteredFarms.length} farms · ${activeCluster.totalTonnes.toFixed(1)}t consolidated</div>`
        )
        .addTo(group);

      if (winnerOp) {
        L.polyline(
          [
            [winnerOp.lat, winnerOp.lng],
            [centroid.lat, centroid.lng],
          ],
          {
            color: '#0F3D2E',
            weight: 2.5,
            dashArray: '6 5',
            opacity: 0.9,
          }
        )
          .bindPopup(
            `<div style="font-size:12px"><strong>Baler Dispatch Leg</strong><br/>${winnerOp.name} to Cluster (${activeCluster.winner.opDistKm} km)</div>`
          )
          .addTo(group);

        const opMidLat = (winnerOp.lat + centroid.lat) / 2;
        const opMidLng = (winnerOp.lng + centroid.lng) / 2;
        L.circleMarker([opMidLat, opMidLng], {
          radius: 0,
          opacity: 0,
          fillOpacity: 0,
          interactive: false,
        })
          .bindTooltip(`Baler ${activeCluster.winner.opDistKm} km`, {
            permanent: true,
            direction: 'center',
            className: 'parali-dist-tooltip',
            interactive: false,
          })
          .addTo(group);
      }

      if (winnerBuyer) {
        L.polyline(
          [
            [centroid.lat, centroid.lng],
            [winnerBuyer.lat, winnerBuyer.lng],
          ],
          {
            color: '#0F3D2E',
            weight: 2.5,
            dashArray: '6 5',
            opacity: 0.9,
          }
        )
          .bindPopup(
            `<div style="font-size:12px"><strong>Biomass Haul Leg</strong><br/>Cluster to ${winnerBuyer.name} (${activeCluster.winner.haulDistKm} km)</div>`
          )
          .addTo(group);

        const haulMidLat = (centroid.lat + winnerBuyer.lat) / 2;
        const haulMidLng = (centroid.lng + winnerBuyer.lng) / 2;
        L.circleMarker([haulMidLat, haulMidLng], {
          radius: 0,
          opacity: 0,
          fillOpacity: 0,
          interactive: false,
        })
          .bindTooltip(`Haul ${activeCluster.winner.haulDistKm} km`, {
            permanent: true,
            direction: 'center',
            className: 'parali-dist-tooltip',
            interactive: false,
          })
          .addTo(group);
      }
    }

    const truckSvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`;
    const factorySvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/></svg>`;

    // 3. Fire hotspots (Soft red radar circles)
    for (const hs of hotspots) {
      L.marker([hs.lat, hs.lng], {
        icon: makeFireRadarIcon(),
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45">
            <strong style="color:#DC2626">Fire Hotspot · ${hs.label}</strong><br/>
            FRP: ${hs.frpMw} MW · Severity: ${hs.severity.toUpperCase()}<br/>
            Detected: ${hs.detectedAgo}
          </div>`
        )
        .addTo(group);
    }

    // 4. Farms (Amber dots with acre count vs Crisp emerald clustered rings)
    for (const farm of farms) {
      const isClustered = farm.status === 'clustered';
      L.marker([farm.lat, farm.lng], {
        icon: makeFarmBadgeIcon(farm.acres, isClustered),
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45">
            <strong>${farm.farmerName} (${farm.id})</strong><br/>
            ${farm.village} · ${farm.acres} acres (${farm.tonnes.toFixed(1)}t)<br/>
            Sowing in ${farm.daysToSowing} days · Status: <strong>${isClustered ? 'Clustered' : 'Waiting'}</strong>
          </div>`
        )
        .addTo(group);
    }

    // 5. Operators (Truck pill badges)
    for (const op of operators) {
      const isSelected = activeCluster.winner?.operatorId === op.id;
      L.marker([op.lat, op.lng], {
        icon: makePillSvgBadge(
          truckSvg,
          isSelected ? '#0F3D2E' : '#334155',
          isSelected ? '#0F3D2E' : '#FFFFFF',
          isSelected ? '#FFFFFF' : '#1E293B',
          op.id.replace('OP-', 'T')
        ),
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45">
            <strong style="color:#0F3D2E">${op.name} (${op.id})</strong><br/>
            ${op.equipment}<br/>
            Rate: PKR ${op.ratePerTonnePkr.toLocaleString()}/t · Driver: ${op.driverName}
          </div>`
        )
        .addTo(group);
    }

    // 6. Industrial buyers (Factory pill badges)
    for (const buyer of buyers) {
      const isSelected = activeCluster.winner?.buyerId === buyer.id;
      L.marker([buyer.lat, buyer.lng], {
        icon: makePillSvgBadge(
          factorySvg,
          buyer.acceptsRawRiceStraw ? (isSelected ? '#0F3D2E' : '#4B5563') : '#9CA3AF',
          isSelected ? '#ECFDF5' : buyer.acceptsRawRiceStraw ? '#FFFFFF' : '#F3F4F6',
          buyer.acceptsRawRiceStraw ? '#0F3D2E' : '#6B7280',
          buyer.id.replace('BUY-', 'B')
        ),
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45">
            <strong style="color:#0F3D2E">${buyer.name} (${buyer.id})</strong><br/>
            Pays: PKR ${buyer.pricePerTonnePkr.toLocaleString()}/t (${buyer.coalSavingsPct}% fuel savings)<br/>
            Raw Rice Straw: <strong>${buyer.acceptsRawRiceStraw ? 'Eligible' : 'Rejected (Silica Limit)'}</strong><br/>
            <span style="color:#4B5563">${buyer.specNote}</span>
          </div>`
        )
        .addTo(group);
    }

    // 7. Active Farmer Pin marker
    L.marker([activePin.lat, activePin.lng], {
      icon: makeActivePinIcon(),
      zIndexOffset: 900,
    })
      .bindPopup(
        `<div style="font-size:12px;line-height:1.45">
          <strong style="color:#0F3D2E">Active Farmer Pin</strong><br/>
          ${activePin.label}<br/>
          <span style="font-family:'Inter',system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;font-size:11px">${activePin.sublabel}</span><br/>
          <span style="color:#4B5563">${
            isRelocatedZone
              ? '3 waiting farms + 1 baler + 1 bio-coal buyer synced within 3–6 km'
              : 'Tap anywhere on map to relocate pin'
          }</span>
        </div>`
      )
      .addTo(group);
  }, [state]);

  const showResetHighlight = state.isRelocatedZone || state.activePin.id !== 'PIN-MURIDKE';

  return (
    <div className="relative w-full h-full min-h-[260px] bg-[#ECEFE9] overflow-hidden">
      <div
        ref={containerRef}
        data-testid={testId}
        className={`w-full h-full ${onMapTap ? 'cursor-crosshair' : ''}`}
        aria-label="ParaliGrid Interactive Stubble Logistics Map"
      />

      {/* Top-left floating bar: tap hint + Reset to Punjab Rice Belt */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 right-14 z-[500] flex flex-wrap items-center gap-2">
        <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7E0] bg-white/95 backdrop-blur-sm px-2.5 py-1.5 text-[11px] font-medium text-[#111827] shadow-xs">
          <MapPin className="w-3.5 h-3.5 text-[#0F3D2E] shrink-0" strokeWidth={1.75} />
          <span className="truncate max-w-[200px]">
            {state.isRelocatedZone
              ? `Relocated: ${state.activePin.label}`
              : 'Tap map to move farmer pin'}
          </span>
        </div>

        {onResetToPunjab && (
          <button
            type="button"
            onClick={onResetToPunjab}
            aria-label="Reset to Punjab Rice Belt"
            className={`pointer-events-auto min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm transition-colors cursor-pointer whitespace-nowrap shadow-xs ${
              showResetHighlight
                ? 'border-amber-300 bg-amber-50/95 text-[#92400E] hover:bg-amber-100'
                : 'border-[#E4E7E0] bg-white/95 text-[#111827] hover:bg-[#F5F6F2]'
            }`}
          >
            <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
            <span>Reset to Punjab Rice Belt</span>
          </button>
        )}
      </div>

      {/* Crisp daylight map legend */}
      <div
        className={`pointer-events-none absolute left-2.5 right-2.5 bottom-2.5 z-[500] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[#E4E7E0] bg-white/95 backdrop-blur-sm px-3 py-1.5 text-[#374151] shadow-xs ${
          compactLegend ? 'text-[10px]' : 'text-[11px]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0F3D2E] border border-white ring-1 ring-[#0F3D2E]/30" />
          <span>Your Pin</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]/20 border border-[#DC2626] flex items-center justify-center">
            <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]" />
          </span>
          <span className="tabular-nums">Fire Hotspot ({state.hotspots.length})</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
          <span>Waiting Farm</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-white border-2 border-[#0F3D2E]" />
          <span>Clustered</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#334155]" />
          <span>Baler</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0F3D2E]/20 border border-[#0F3D2E]" />
          <span>Buyer</span>
        </span>
      </div>
    </div>
  );
};
