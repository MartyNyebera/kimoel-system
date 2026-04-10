import { useEffect, useState, useRef, useCallback } from 'react';
import { MapPin, WifiOff, RefreshCw, Gauge } from 'lucide-react';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? 'https://employee-po-system.onrender.com'
    : '';

interface DriverLocation {
  driver_id: number;
  driver_name: string;
  latitude: string;
  longitude: string;
  speed: string | number | null;
  timestamp: string;
  vehicle_name?: string;
  plate_number?: string;
  current_odometer?: number;
}

// Leaflet map loaded via CDN inside a sandboxed iframe.
// Parent sends UPDATE_DRIVERS messages to update markers in real time.
const MAP_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script>
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%}
  .mi{width:36px;height:36px;border-radius:50%;border:3px solid #fff;
      box-shadow:0 2px 8px rgba(0,0,0,.4);display:flex;align-items:center;
      justify-content:center;font-size:16px}
  .moving{background:#f59e0b}
  .stopped{background:#6b7280}
  .pc{font-family:sans-serif;min-width:160px}
  .pn{font-weight:700;font-size:14px;margin-bottom:4px;color:#1e293b}
  .pr{display:flex;justify-content:space-between;font-size:12px;color:#475569;margin:2px 0}
  .pb{padding:1px 6px;border-radius:4px;font-weight:600;font-size:11px}
  .bm{background:#fef3c7;color:#d97706}
  .bs{background:#f1f5f9;color:#64748b}
</style>
</head>
<body>
<div id="map"></div>
<script>
var map = L.map('map');
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap contributors', maxZoom: 19
}).addTo(map);
map.setView([14.5995, 120.9842], 12);

var markers = {};

function makeIcon(moving) {
  return L.divIcon({
    className: '',
    html: '<div class="mi ' + (moving ? 'moving' : 'stopped') + '">\uD83D\uDE97</div>',
    iconSize: [36, 36], iconAnchor: [18, 18], popupAnchor: [0, -22]
  });
}

function toKmh(v) {
  var s = parseFloat(v) || 0;
  return s < 50 ? Math.round(s * 3.6) : Math.round(s);
}

function updateDrivers(drivers) {
  var seen = {};
  drivers.forEach(function(d) {
    var lat = parseFloat(d.latitude), lng = parseFloat(d.longitude);
    if (isNaN(lat) || isNaN(lng)) return;
    var s = toKmh(d.speed), mv = s > 2, id = String(d.driver_id);
    seen[id] = true;
    var popup =
      '<div class="pc"><div class="pn">' + d.driver_name + '</div>' +
      (d.vehicle_name ? '<div class="pr"><span>Vehicle</span><span>' + d.vehicle_name + '</span></div>' : '') +
      (d.plate_number ? '<div class="pr"><span>Plate</span><span>' + d.plate_number + '</span></div>' : '') +
      '<div class="pr"><span>Speed</span><span>' + s + ' km/h</span></div>' +
      (d.current_odometer ? '<div class="pr"><span>ODO</span><span>' + parseFloat(d.current_odometer).toFixed(1) + ' km</span></div>' : '') +
      '<div class="pr"><span>Status</span><span class="pb ' + (mv ? 'bm' : 'bs') + '">' + (mv ? 'Moving' : 'Stopped') + '</span></div>' +
      '<div class="pr" style="color:#94a3b8;font-size:11px"><span>Updated</span><span>' + new Date(d.timestamp).toLocaleTimeString() + '</span></div>' +
      '</div>';
    if (markers[id]) {
      markers[id].setLatLng([lat, lng]);
      markers[id].setIcon(makeIcon(mv));
      markers[id].getPopup().setContent(popup);
    } else {
      markers[id] = L.marker([lat, lng], { icon: makeIcon(mv) }).bindPopup(popup).addTo(map);
    }
  });
  Object.keys(markers).forEach(function(id) {
    if (!seen[id]) { map.removeLayer(markers[id]); delete markers[id]; }
  });
  var active = Object.values(markers);
  if (active.length === 1) map.setView(active[0].getLatLng(), 15);
  else if (active.length > 1) map.fitBounds(L.featureGroup(active).getBounds().pad(0.2));
}

window.addEventListener('message', function(e) {
  if (e.data && e.data.type === 'UPDATE_DRIVERS') updateDrivers(e.data.drivers || []);
});
<\/script>
</body>
</html>`;

export function LiveVehicleMap() {
  const [drivers, setDrivers] = useState<DriverLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const pushToMap = useCallback((data: DriverLocation[]) => {
    setDrivers(Array.isArray(data) ? data : []);
    setLastUpdated(new Date());
    setLoading(false);
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        { type: 'UPDATE_DRIVERS', drivers: data }, '*'
      );
    }
  }, []);

  const fetchLocations = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/driver/locations/live`);
      if (!res.ok) throw new Error('fetch failed');
      const data: DriverLocation[] = await res.json();
      pushToMap(data);
    } catch (e) {
      console.error('[LiveVehicleMap] poll error:', e);
      setLoading(false);
    }
  }, [pushToMap]);

  useEffect(() => {
    // Initial load via REST
    fetchLocations();

    // Connect SSE for real-time push — server sends update on every driver ping
    let es: EventSource | null = null;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;

    const connectSSE = () => {
      es = new EventSource(`${API_BASE}/api/driver/locations/stream`);

      es.onmessage = (event) => {
        try {
          const data: DriverLocation[] = JSON.parse(event.data);
          pushToMap(data);
        } catch (e) {
          console.error('[LiveVehicleMap] SSE parse error:', e);
        }
      };

      es.onerror = () => {
        console.warn('[LiveVehicleMap] SSE error, falling back to 3s polling');
        es?.close();
        // Fall back to polling every 3s if SSE fails
        if (!fallbackInterval) {
          fallbackInterval = setInterval(fetchLocations, 3000);
        }
      };
    };

    connectSSE();

    return () => {
      es?.close();
      if (fallbackInterval) clearInterval(fallbackInterval);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [fetchLocations, pushToMap]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchLocations();
    setIsRefreshing(false);
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-white to-slate-50">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-100 rounded-lg">
            <MapPin className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Live GPS Tracking</h2>
            <p className="text-xs text-slate-500">Real-time driver locations — updates every 5s</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <div className={`w-2 h-2 rounded-full ${drivers.length > 0 ? 'bg-green-500 animate-pulse' : 'bg-gray-400'}`} />
            <span>{drivers.length} active driver{drivers.length !== 1 ? 's' : ''}</span>
          </div>
          <span className="text-xs text-slate-400">{lastUpdated.toLocaleTimeString()}</span>
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Leaflet Map in sandboxed iframe */}
      <div className="flex-1 relative" style={{ minHeight: '500px' }}>
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-50 z-10">
            <div className="flex flex-col items-center gap-2 text-slate-500">
              <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-500 animate-spin" />
              <span className="text-sm">Loading map...</span>
            </div>
          </div>
        )}
        <iframe
          ref={iframeRef}
          srcDoc={MAP_HTML}
          className="w-full h-full border-0"
          style={{ minHeight: '500px' }}
          title="Live GPS Map"
          sandbox="allow-scripts"
        />
      </div>

      {/* Driver cards */}
      <div className="border-t border-slate-200 p-4 bg-slate-50">
        <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Active Drivers</div>
        {drivers.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-slate-400">
            <WifiOff className="w-8 h-8 opacity-40" />
            <span className="text-sm">No drivers currently tracking</span>
            <span className="text-xs">Drivers appear here when they start GPS tracking</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {drivers.map(d => {
              const s = parseFloat(String(d.speed)) || 0;
              const kmh = s < 50 ? Math.round(s * 3.6) : Math.round(s);
              const isMoving = kmh > 2;
              return (
                <div key={d.driver_id} className="flex items-center gap-3 p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                  <div className={`w-3 h-3 rounded-full flex-shrink-0 ${isMoving ? 'bg-amber-400' : 'bg-slate-400'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-slate-800 text-sm truncate">{d.driver_name}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {d.vehicle_name || 'No vehicle'}{d.plate_number ? ` — ${d.plate_number}` : ''}
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="flex items-center gap-1 text-sm font-bold text-slate-700">
                      <Gauge className="w-3.5 h-3.5 text-slate-400" />
                      {kmh} km/h
                    </div>
                    {d.current_odometer && (
                      <div className="text-xs text-slate-400">
                        {parseFloat(String(d.current_odometer)).toFixed(0)} km ODO
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
