import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, Crosshair, Layers, LocateFixed, Navigation } from 'lucide-react';
import type { LiveDriverRecord, RideDoc, VehicleCategory } from '../../types/schema';

interface GoogleFleetMapProps {
  apiKey: string;
  mapId: string;
  drivers: LiveDriverRecord[];
  showOffline: boolean;
  selectedDriverId: string | null;
  selectedRide: RideDoc | null;
  onSelectDriver: (driverId: string) => void;
}

const DEFAULT_CENTER: google.maps.LatLngLiteral = { lat: 18.5204, lng: 73.8567 };
const DEFAULT_ZOOM = 12;

type GoogleMapType = 'roadmap' | 'satellite' | 'hybrid';

function VehicleSvg({ category, fill }: { category: VehicleCategory; fill: string }) {
  if (category === 'auto') {
    return (
      <svg viewBox="0 0 28 28" width="22" height="22" aria-hidden="true">
        <path
          d="M14 2 L21 7 L22 21 Q22 25 14 25 Q6 25 6 21 L7 7 Z"
          fill={fill}
          stroke="#0F172A"
          strokeWidth="1.8"
        />
        <path d="M9 9 L19 9 L18 14 L10 14 Z" fill="#FACC15" opacity="0.92" />
        <circle cx="14" cy="5.2" r="1.6" fill="#FFFFFF" />
      </svg>
    );
  }
  if (category === 'bike') {
    return (
      <svg viewBox="0 0 28 28" width="22" height="22" aria-hidden="true">
        <rect
          x="11"
          y="2"
          width="6"
          height="24"
          rx="3"
          fill={fill}
          stroke="#0F172A"
          strokeWidth="1.7"
        />
        <rect x="7" y="7" width="14" height="2.6" rx="1.3" fill="#0F172A" />
        <circle cx="14" cy="14" r="3" fill="#FACC15" stroke="#0F172A" strokeWidth="1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" width="22" height="22" aria-hidden="true">
      <rect
        x="6.5"
        y="2.5"
        width="15"
        height="23"
        rx="5.5"
        fill={fill}
        stroke="#0F172A"
        strokeWidth="1.8"
      />
      <path d="M9 8.5 Q14 6.5 19 8.5 L18.2 13 L9.8 13 Z" fill="#E0F2FE" />
      <rect x="9.5" y="15" width="9" height="5" rx="1.5" fill="#0F172A" opacity="0.28" />
      <path d="M12 4.5 L16 4.5" stroke="#FACC15" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function SmoothDriverMarker({
  rec,
  isSelected,
  onSelect,
}: {
  rec: LiveDriverRecord;
  isSelected: boolean;
  onSelect: (driverId: string) => void;
}) {
  const loc = rec.location!;
  const [pos, setPos] = useState<google.maps.LatLngLiteral>({ lat: loc.lat, lng: loc.lng });
  const posRef = useRef<google.maps.LatLngLiteral>({ lat: loc.lat, lng: loc.lng });
  const angleRef = useRef<number>(loc.heading);
  const [displayAngle, setDisplayAngle] = useState<number>(loc.heading);

  useEffect(() => {
    const start = posRef.current;
    const dx = Math.abs(start.lat - loc.lat);
    const dy = Math.abs(start.lng - loc.lng);
    if (dx < 0.00001 && dy < 0.00001) return;

    const startTime = performance.now();
    const duration = 750;
    let frame = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = {
        lat: start.lat + (loc.lat - start.lat) * eased,
        lng: start.lng + (loc.lng - start.lng) * eased,
      };
      posRef.current = next;
      setPos(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [loc.lat, loc.lng]);

  useEffect(() => {
    const delta = ((loc.heading - angleRef.current + 540) % 360) - 180;
    if (Math.abs(delta) > 0.5) {
      angleRef.current += delta;
      setDisplayAngle(angleRef.current);
    }
  }, [loc.heading]);

  const fill =
    rec.state === 'online_available'
      ? '#10B981'
      : rec.state === 'on_trip'
        ? '#0284C7'
        : '#94A3B8';

  const zIndex = isSelected
    ? 1000
    : rec.state === 'on_trip'
      ? 500
      : rec.state === 'online_available'
        ? 200
        : 50;

  return (
    <AdvancedMarker
      position={pos}
      zIndex={zIndex}
      title={`${rec.driver.fullName} • ${rec.driver.plateNumber || 'Vehicle'}`}
      onClick={() => onSelect(rec.driver.driverId)}
    >
      <div
        className={`relative flex h-11 w-11 cursor-pointer items-center justify-center transition-transform ${
          rec.state === 'offline' ? 'opacity-60' : 'opacity-100'
        } ${isSelected ? 'scale-115' : ''}`}
      >
        {(rec.state === 'on_trip' || rec.isStaleGps || isSelected) && (
          <span
            aria-hidden="true"
            className={`absolute inset-0.5 rounded-full border-2 ${
              rec.state === 'on_trip' ? 'driver-pulse-ring' : ''
            }`}
            style={{
              borderColor: rec.isStaleGps
                ? '#F59E0B'
                : rec.state === 'on_trip'
                  ? '#FACC15'
                  : '#0F172A',
              backgroundColor:
                rec.state === 'on_trip'
                  ? 'rgb(250 204 21 / 0.25)'
                  : rec.isStaleGps
                    ? 'rgb(245 158 11 / 0.22)'
                    : 'transparent',
            }}
          />
        )}
        {rec.state === 'on_trip' && (
          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-brand bg-navy px-1.5 py-px text-[9px] font-extrabold text-brand shadow">
            ON TRIP
          </span>
        )}
        {rec.state !== 'on_trip' && rec.isStaleGps && (
          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-500 px-1.5 py-px text-[9px] font-extrabold text-navy shadow">
            STALE
          </span>
        )}
        <div
          className="leaflet-vehicle-rotator flex h-8 w-8 items-center justify-center rounded-full border-2 bg-white shadow-md"
          style={{
            borderColor: isSelected ? '#FACC15' : '#0F172A',
            transform: `rotate(${displayAngle}deg)`,
          }}
        >
          <VehicleSvg category={rec.driver.vehicleCategory} fill={fill} />
        </div>
      </div>
    </AdvancedMarker>
  );
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function ActiveRideRouteOverlay({
  ride,
  driverLocation,
  onMeta,
}: {
  ride: RideDoc | null;
  driverLocation: google.maps.LatLngLiteral | null;
  onMeta: (meta: { label: string } | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onMetaRef = useRef(onMeta);
  onMetaRef.current = onMeta;

  const pLat = ride?.pickup.lat ?? null;
  const pLng = ride?.pickup.lng ?? null;
  const dLat = ride?.drop.lat ?? null;
  const dLng = ride?.drop.lng ?? null;
  const drvLat = driverLocation?.lat ?? null;
  const drvLng = driverLocation?.lng ?? null;
  const originKey = pLat !== null && pLng !== null ? `${pLat.toFixed(5)},${pLng.toFixed(5)}` : '';
  const destKey = dLat !== null && dLng !== null ? `${dLat.toFixed(5)},${dLng.toFixed(5)}` : '';

  useEffect(() => {
    const clearPolylines = () => {
      for (const p of polylinesRef.current) p.setMap(null);
      polylinesRef.current = [];
    };

    if (!map || !originKey || !destKey || pLat === null || pLng === null || dLat === null || dLng === null) {
      clearPolylines();
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onMetaRef.current(null);
      return;
    }

    const requestKey = `${originKey}->${destKey}`;
    if (lastFetchedKeyRef.current === requestKey) {
      for (const p of polylinesRef.current) {
        if (p.getMap() !== map) p.setMap(map);
      }
      return;
    }

    const drawStraightFallback = () => {
      clearPolylines();
      const line = new google.maps.Polyline({
        path: [
          { lat: pLat, lng: pLng },
          { lat: dLat, lng: dLng },
        ],
        strokeColor: '#0284C7',
        strokeOpacity: 0.85,
        strokeWeight: 4,
        map,
      });
      polylinesRef.current = [line];
      const bounds = new google.maps.LatLngBounds();
      bounds.extend({ lat: pLat, lng: pLng });
      bounds.extend({ lat: dLat, lng: dLng });
      if (drvLat !== null && drvLng !== null) bounds.extend({ lat: drvLat, lng: drvLng });
      map.fitBounds(bounds, 72);
      onMetaRef.current({ label: 'Direct Line (Enable Routes API for roads)' });
    };

    if (!routesLib) {
      drawStraightFallback();
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      clearPolylines();
      lastFetchedKeyRef.current = null;
      const req: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: pLat, lng: pLng },
        destination: { lat: dLat, lng: dLng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };
      activePromise = routesLib.Route.computeRoutes(req);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        const primary = routes?.[0];
        if (!primary) {
          drawStraightFallback();
          return;
        }
        clearPolylines();
        const created = primary.createPolylines();
        for (const p of created) {
          p.setOptions({ strokeColor: '#0F172A', strokeWeight: 6, strokeOpacity: 0.9 });
          p.setMap(map);
        }
        polylinesRef.current = created;
        if (primary.viewport) {
          map.fitBounds(primary.viewport, 72);
        }
        const km = primary.distanceMeters ? `${(primary.distanceMeters / 1000).toFixed(1)} km` : '';
        const mins = primary.durationMillis ? `${Math.round(primary.durationMillis / 60000)} min` : '';
        onMetaRef.current({
          label: `Google Route${km ? ` • ${km}` : ''}${mins ? ` (${mins})` : ''}`,
        });
      })
      .catch(() => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        drawStraightFallback();
      });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, destKey, pLat, pLng, dLat, dLng, drvLat, drvLng]);

  useEffect(() => {
    return () => {
      for (const p of polylinesRef.current) p.setMap(null);
      polylinesRef.current = [];
    };
  }, []);

  if (!ride) return null;

  return (
    <>
      {pLat !== null && pLng !== null && (
        <AdvancedMarker
          position={{ lat: pLat, lng: pLng }}
          zIndex={800}
          title={`Pickup: ${ride.pickup.address}`}
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-xs font-extrabold text-white shadow-md">
            P
          </div>
        </AdvancedMarker>
      )}
      {dLat !== null && dLng !== null && (
        <AdvancedMarker
          position={{ lat: dLat, lng: dLng }}
          zIndex={800}
          title={`Drop: ${ride.drop.address}`}
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-rose-600 text-xs font-extrabold text-white shadow-md">
            D
          </div>
        </AdvancedMarker>
      )}
    </>
  );
}

function FleetCameraController({
  visibleDrivers,
  selectedDriver,
  selectedRide,
  followSelected,
  fitTrigger,
}: {
  visibleDrivers: LiveDriverRecord[];
  selectedDriver: LiveDriverRecord | null;
  selectedRide: RideDoc | null;
  followSelected: boolean;
  fitTrigger: number;
}) {
  const map = useMap();
  const hasAutoFittedRef = useRef(false);

  const fitFleet = useCallback(() => {
    if (!map) return;
    if (visibleDrivers.length === 0) {
      map.panTo(DEFAULT_CENTER);
      map.setZoom(DEFAULT_ZOOM);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const rec of visibleDrivers) {
      if (rec.location) bounds.extend({ lat: rec.location.lat, lng: rec.location.lng });
    }
    map.fitBounds(bounds, 64);
    const zoom = map.getZoom();
    if (typeof zoom === 'number' && zoom > 15) map.setZoom(15);
  }, [map, visibleDrivers]);

  useEffect(() => {
    if (!map || hasAutoFittedRef.current || visibleDrivers.length === 0 || selectedDriver || selectedRide) {
      return;
    }
    hasAutoFittedRef.current = true;
    fitFleet();
  }, [map, visibleDrivers.length, selectedDriver, selectedRide, fitFleet]);

  useEffect(() => {
    if (fitTrigger > 0) fitFleet();
  }, [fitTrigger, fitFleet]);

  const selLat = selectedDriver?.location?.lat ?? null;
  const selLng = selectedDriver?.location?.lng ?? null;

  useEffect(() => {
    if (!map || !followSelected || selectedRide || selLat === null || selLng === null) return;
    map.panTo({ lat: selLat, lng: selLng });
  }, [map, followSelected, selectedRide, selLat, selLng]);

  return null;
}

export function GoogleFleetMap({
  apiKey,
  mapId,
  drivers,
  showOffline,
  selectedDriverId,
  selectedRide,
  onSelectDriver,
}: GoogleFleetMapProps) {
  const [mapType, setMapType] = useState<GoogleMapType>('roadmap');
  const [followSelected, setFollowSelected] = useState(true);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [routeMeta, setRouteMeta] = useState<{ label: string } | null>(null);

  useEffect(() => {
    const win = window as Window & { gm_authFailure?: () => void };
    const prev = win.gm_authFailure;
    win.gm_authFailure = () => {
      setAuthError(
        'Google Maps rejected this API key (check Maps JavaScript API enablement, billing, or HTTP referrer restrictions).',
      );
      if (typeof prev === 'function') prev();
    };
    return () => {
      win.gm_authFailure = prev;
    };
  }, []);

  const visibleDrivers = useMemo(
    () => drivers.filter((rec) => rec.location !== null && (showOffline || rec.state !== 'offline')),
    [drivers, showOffline],
  );

  const selectedDriver = useMemo(
    () => drivers.find((d) => d.driver.driverId === selectedDriverId) ?? null,
    [drivers, selectedDriverId],
  );

  const rideDriverLoc = useMemo(() => {
    if (!selectedRide?.driverId) return null;
    const found = drivers.find((d) => d.driver.driverId === selectedRide.driverId);
    return found?.location ? { lat: found.location.lat, lng: found.location.lng } : null;
  }, [selectedRide, drivers]);

  const cycleMapType = () => {
    setMapType((prev) =>
      prev === 'roadmap' ? 'hybrid' : prev === 'hybrid' ? 'satellite' : 'roadmap',
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-200">
      <APIProvider
        apiKey={apiKey}
        libraries={['marker', 'routes']}
        language="en"
        region="IN"
        onError={() => {
          setAuthError('Unable to load Google Maps JavaScript SDK.');
        }}
      >
        <GoogleMap
          mapId={mapId}
          defaultCenter={DEFAULT_CENTER}
          defaultZoom={DEFAULT_ZOOM}
          mapTypeId={mapType}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          className="h-full w-full"
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
        >
          <FleetCameraController
            visibleDrivers={visibleDrivers}
            selectedDriver={selectedDriver}
            selectedRide={selectedRide}
            followSelected={followSelected}
            fitTrigger={fitTrigger}
          />
          {visibleDrivers.map((rec) => (
            <SmoothDriverMarker
              key={rec.driver.driverId}
              rec={rec}
              isSelected={rec.driver.driverId === selectedDriverId}
              onSelect={onSelectDriver}
            />
          ))}
          <ActiveRideRouteOverlay
            ride={selectedRide}
            driverLocation={rideDriverLoc}
            onMeta={setRouteMeta}
          />
        </GoogleMap>
      </APIProvider>

      {authError && (
        <div
          role="alert"
          className="absolute left-3 right-3 top-3 z-20 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950 shadow-lg"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>{authError}</span>
        </div>
      )}

      {/* Top-right floating controls */}
      <div className={`absolute right-3 ${authError ? 'top-20' : 'top-3'} z-10 flex flex-col gap-2`}>
        <button
          type="button"
          onClick={cycleMapType}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/95 px-3 py-2 text-xs font-semibold capitalize text-ink shadow-md backdrop-blur-sm hover:bg-surface"
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          Google: {mapType}
        </button>
        <button
          type="button"
          onClick={() => setFitTrigger((v) => v + 1)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/95 px-3 py-2 text-xs font-semibold text-ink shadow-md backdrop-blur-sm hover:bg-surface"
        >
          <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
          Fit Fleet
        </button>
        <button
          type="button"
          aria-pressed={followSelected}
          onClick={() => setFollowSelected((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-md backdrop-blur-sm ${
            followSelected
              ? 'border-amber-400 bg-brand text-navy'
              : 'border-line bg-surface/95 text-ink-secondary hover:bg-surface'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          Follow: {followSelected ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* Bottom-left legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden flex-wrap items-center gap-3 rounded-xl border border-line bg-surface/95 px-3 py-2 text-[11px] font-semibold text-ink shadow-md backdrop-blur-sm sm:flex">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          Online
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-600 ring-2 ring-brand" />
          On Trip
        </span>
        {showOffline && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
            Offline
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
          Stale GPS (&gt;2m)
        </span>
        {routeMeta && (
          <span className="flex items-center gap-1 text-sky-800">
            <Navigation className="h-3 w-3" aria-hidden="true" />
            {routeMeta.label}
          </span>
        )}
      </div>
    </div>
  );
}
