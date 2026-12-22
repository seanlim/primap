"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Crosshair, Map as MapIcon, MapPin } from "lucide-react";
import OneMap, { SINGAPORE_LAT_LNG } from "../../lib/config/onemap";
import { Map as LeafletMap } from "leaflet";
import { type Axis, isOutsideSingapore, parseCoordinate, parseCoordinatePair } from "@/lib/utils/coordinates";

interface LocationPickerProps {
  lat?: number | null;
  lng?: number | null;
  /** Accuracy in metres of the stored location's GPS fix; null when typed or map-tapped. */
  accuracy?: number | null;
  /** Called with nulls when a coordinate field is emptied. */
  onLocationChange: (lat: number | null, lng: number | null, accuracy: number | null) => void;
  className?: string;
  /** Whether the picker is on screen; GPS is only watched while it is. */
  active?: boolean;
}

interface GpsFix {
  lat: number;
  lng: number;
  accuracy: number;
}

const GPS_ERROR_MESSAGE: Record<number, string> = {
  1: "Location permission is off. Allow location access for this site, or type the coordinates.",
  2: "GPS signal lost. Still trying; move to open sky or type the coordinates.",
  3: "GPS is taking a while. Keep waiting, refresh, or type the coordinates.",
};

function accuracyClass(metres: number) {
  if (metres <= 10) return "text-green-700";
  if (metres <= 30) return "text-amber-700";
  return "text-red-600";
}

const PICKER_ZOOM = 18

const RANGE_MESSAGE: Record<Axis, string> = {
  lat: "Latitude must be between -90 and 90.",
  lng: "Longitude must be between -180 and 180.",
};

const INPUT_CLASS =
  "w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

function formatCoordinate(value: number | null | undefined) {
  return value == null ? "" : String(Number(value.toFixed(6)));
}

export function LocationPicker({
  lat,
  lng,
  accuracy = null,
  onLocationChange,
  className = "w-full h-48 rounded-xl overflow-hidden",
  active = true,
}: LocationPickerProps) {
  const mapRef = useRef<LeafletMap | null>(null);
  const fieldId = useId();
  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  const hasCoords = lat != null && lng != null;
  const watchIdRef = useRef<number | null>(null);
  const [watching, setWatching] = useState(false);
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);

  const stopWatching = () => {
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
    watchIdRef.current = null;
    setWatching(false);
    setFix(null);
  };

  const startWatching = () => {
    if (!navigator.geolocation) {
      setGpsError("This device cannot provide a GPS location. Type the coordinates instead.");
      return;
    }
    stopWatching();
    setGpsError(null);
    setWatching(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        setGpsError(null);
        setFix({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
      },
      (error) => {
        setGpsError(GPS_ERROR_MESSAGE[error.code] ?? error.message);
        if (error.code === 1) stopWatching();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  };

  const lockFix = () => {
    if (!fix) return;
    onLocationChange(fix.lat, fix.lng, fix.accuracy);
    stopWatching();
  };

  const setManualLocation = (nextLat: number, nextLng: number) => {
    if (watchIdRef.current !== null) stopWatching();
    onLocationChange(nextLat, nextLng, null);
  };
  const [text, setText] = useState<Record<Axis, string>>(() => ({
    lat: formatCoordinate(lat),
    lng: formatCoordinate(lng),
  }));

  // Reflect locations set by a map tap or geolocation, but leave the fields
  // alone when they already parse to the incoming value (mid-typing) or the
  // location was cleared, so the other field keeps what was typed.
  useEffect(() => {
    setText((current) => ({
      lat: lat == null || parseCoordinate(current.lat, "lat") === lat ? current.lat : formatCoordinate(lat),
      lng: lng == null || parseCoordinate(current.lng, "lng") === lng ? current.lng : formatCoordinate(lng),
    }));
  }, [lat, lng]);

  const commit = (next: Record<Axis, string>) => {
    setText(next);
    const nextLat = parseCoordinate(next.lat, "lat");
    const nextLng = parseCoordinate(next.lng, "lng");
    if (nextLat !== null && nextLng !== null) setManualLocation(nextLat, nextLng);
    else if (hasCoords && (!next.lat.trim() || !next.lng.trim())) onLocationChange(null, null, null);
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pair = parseCoordinatePair(event.clipboardData.getData("text"));
    if (!pair) return;
    event.preventDefault();
    commit({ lat: String(pair.lat), lng: String(pair.lng) });
  };

  const typedLat = parseCoordinate(text.lat, "lat");
  const typedLng = parseCoordinate(text.lng, "lng");
  const showOutsideWarning = typedLat !== null && typedLng !== null && isOutsideSingapore(typedLat, typedLng);

  // Track online/offline to re-attempt map init on reconnect
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // GPS works without a network, so a missing location starts a watch even offline.
  useEffect(() => {
    if (!active) return;
    if (!hasCoords) startWatching();
    return () => {
      if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (fix) mapRef.current?.flyTo([fix.lat, fix.lng], PICKER_ZOOM);
  }, [fix]);

  useEffect(() => {
    if (hasCoords) {
      mapRef.current?.flyTo([lat, lng], PICKER_ZOOM);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng]);

  const pinPosition: [number, number] | null =
    watching && fix ? [fix.lat, fix.lng] : hasCoords ? [lat, lng] : null;

  const coordinateField = (axis: Axis, label: string, placeholder: string) => {
    const invalid = text[axis].trim() !== "" && parseCoordinate(text[axis], axis) === null;
    return (
      <div>
        <label htmlFor={`${fieldId}-${axis}`} className="block text-xs font-medium text-gray-500 mb-1">
          {label}
        </label>
        <input
          id={`${fieldId}-${axis}`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text[axis]}
          onChange={(e) => commit({ ...text, [axis]: e.target.value })}
          onPaste={handlePaste}
          aria-invalid={invalid}
          className={INPUT_CLASS}
          placeholder={placeholder}
        />
        {invalid && <p className="text-xs text-red-500 mt-1">{RANGE_MESSAGE[axis]}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {coordinateField("lat", "Latitude", "e.g. 1.35252")}
        {coordinateField("lng", "Longitude", "e.g. 103.82039")}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500" aria-live="polite">
          {watching ? (
            fix ? (
              <>GPS accuracy <span className={`font-semibold ${accuracyClass(fix.accuracy)}`}>±{Math.round(fix.accuracy)} m</span></>
            ) : (
              "Waiting for GPS…"
            )
          ) : hasCoords && accuracy != null ? (
            <>Locked at <span className={`font-semibold ${accuracyClass(accuracy)}`}>±{Math.round(accuracy)} m</span></>
          ) : hasCoords ? (
            "Entered manually"
          ) : null}
        </p>
        {watching ? (
          <button
            type="button"
            onClick={lockFix}
            disabled={!fix}
            className="shrink-0 rounded-lg bg-green-600 px-3 py-2 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50"
          >
            Use current location
          </button>
        ) : (
          <button
            type="button"
            onClick={startWatching}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium text-green-700 hover:bg-green-50"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Get current location
          </button>
        )}
      </div>
      {gpsError && <p className="text-xs text-red-500">{gpsError}</p>}
      {showOutsideWarning && (
        <p className="text-xs text-amber-700 bg-amber-50 px-3 py-2 rounded-lg">
          This point is outside Singapore. Check that latitude and longitude are not swapped.
        </p>
      )}
      <button
        type="button"
        onClick={() => setMapOpen((open) => !open)}
        aria-expanded={mapOpen}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700 hover:text-green-800"
      >
        <MapIcon className="w-3.5 h-3.5" />
        {mapOpen ? "Hide map" : "Show on map"}
      </button>
      {mapOpen && (online ? (
        <OneMap
          ref={mapRef}
          heightPx={192}
          initialCenter={pinPosition ?? SINGAPORE_LAT_LNG}
          dragging={!window.matchMedia?.("(pointer: coarse)").matches}
          points={pinPosition ? [{ position: pinPosition }] : []}
          onClick={(coordinates) => {
            setManualLocation(coordinates[0], coordinates[1]);
          }}
        />
      ) : (
        <div
          className={`${className} bg-gray-100 flex flex-col items-center justify-center gap-2`}
        >
          <MapPin className="w-6 h-6 text-gray-300" />
          <p className="text-xs text-gray-400">Map unavailable offline</p>
        </div>
      ))}
    </div>
  );
}
