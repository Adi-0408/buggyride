import { AlertTriangle } from 'lucide-react';
import type { LiveDriverRecord, RideDoc } from '../../types/schema';
import { GoogleFleetMap } from './GoogleFleetMap';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
const GOOGLE_MAPS_MAP_ID =
  (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID ?? 'DEMO_MAP_ID').trim() || 'DEMO_MAP_ID';

interface LiveFleetMapProps {
  drivers: LiveDriverRecord[];
  showOffline: boolean;
  selectedDriverId: string | null;
  selectedRide: RideDoc | null;
  onSelectDriver: (driverId: string) => void;
}

export function LiveFleetMap(props: LiveFleetMapProps) {
  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-100 p-6">
        <div
          role="alert"
          className="flex max-w-md items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 shadow-sm"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-bold">Google Maps API key missing</p>
            <p className="mt-1 text-xs">
              Set <code className="rounded bg-amber-100 px-1">VITE_GOOGLE_MAPS_API_KEY</code> in{' '}
              <code className="rounded bg-amber-100 px-1">.env.local</code> and restart the dev
              server to load the live fleet map.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <GoogleFleetMap
      apiKey={GOOGLE_MAPS_API_KEY}
      mapId={GOOGLE_MAPS_MAP_ID}
      drivers={props.drivers}
      showOffline={props.showOffline}
      selectedDriverId={props.selectedDriverId}
      selectedRide={props.selectedRide}
      onSelectDriver={props.onSelectDriver}
    />
  );
}
