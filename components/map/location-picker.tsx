"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import OneMap, { SINGAPORE_LAT_LNG } from "../../lib/config/onemap";
import { Map as LeafletMap } from "leaflet";
import { type Axis, isOutsideSingapore, parseCoordinate, parseCoordinatePair } from "@/lib/utils/coordinates";

interface LocationPickerProps {
  lat?: number | null;
  lng?: number | null;
  onLocationChange: (lat: number, lng: number) => void;
  className?: string;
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
  onLocationChange,
  className = "w-full h-48 rounded-xl overflow-hidden",
}: LocationPickerProps) {
  const mapRef = useRef<LeafletMap | null>(null);
  const fieldId = useId();
  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  const hasCoords = lat != null && lng != null;
  const [text, setText] = useState<Record<Axis, string>>(() => ({
    lat: formatCoordinate(lat),
    lng: formatCoordinate(lng),
  }));

  // Reflect locations set by a map tap or geolocation, but leave the fields
  // alone when they already parse to the incoming value (mid-typing).
  useEffect(() => {
    setText((current) => ({
      lat: parseCoordinate(current.lat, "lat") === (lat ?? null) ? current.lat : formatCoordinate(lat),
      lng: parseCoordinate(current.lng, "lng") === (lng ?? null) ? current.lng : formatCoordinate(lng),
    }));
  }, [lat, lng]);

  const commit = (next: Record<Axis, string>) => {
    setText(next);
    const nextLat = parseCoordinate(next.lat, "lat");
    const nextLng = parseCoordinate(next.lng, "lng");
    if (nextLat !== null && nextLng !== null) onLocationChange(nextLat, nextLng);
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

  // Auto-center on user geolocation if no lat/lng props set
  useEffect(() => {
    if (!online || hasCoords || !navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const userLat = position.coords.latitude;
        const userLng = position.coords.longitude;
        mapRef.current?.flyTo([userLat, userLng], PICKER_ZOOM);
        onLocationChange(userLat, userLng);
      },
      () => {
        // Geolocation denied/unavailable — stay at SINGAPORE_LAT_LNG
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, hasCoords]);

  useEffect(() => {
    if (hasCoords) {
      mapRef.current?.flyTo([lat, lng], PICKER_ZOOM);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng]);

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
      {online ? (
        <OneMap
          ref={mapRef}
          heightPx={192}
          initialCenter={hasCoords ? [lat, lng] : SINGAPORE_LAT_LNG}
          points={[
            { position: hasCoords ? [lat, lng] : SINGAPORE_LAT_LNG },
          ]}
          onClick={(coordinates) => {
            onLocationChange(coordinates[0], coordinates[1]);
          }}
        />
      ) : (
        <div
          className={`${className} bg-gray-100 flex flex-col items-center justify-center gap-2`}
        >
          <MapPin className="w-6 h-6 text-gray-300" />
          <p className="text-xs text-gray-400">Map unavailable offline</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {coordinateField("lat", "Latitude", "e.g. 1.35252")}
        {coordinateField("lng", "Longitude", "e.g. 103.82039")}
      </div>
      {showOutsideWarning && (
        <p className="text-xs text-amber-700 bg-amber-50 px-3 py-2 rounded-lg">
          This point is outside Singapore. Check that latitude and longitude are not swapped.
        </p>
      )}
    </div>
  );
}
