const GEOCODING_URL = 'https://data.geopf.fr/geocodage';

export interface AddressLocation {
  label: string;
  lat: number;
  lng: number;
}

interface GeocodingFeature {
  geometry?: {
    coordinates?: number[];
  };
  properties?: {
    label?: string;
    id?: string;
  };
}

interface GeocodingResponse {
  features?: GeocodingFeature[];
}

const reverseAddressCache = new Map<string, Promise<string | null>>();

async function fetchFeatures(url: string): Promise<GeocodingFeature[]> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Le service d’adresses est indisponible (${response.status}).`);
  }

  const result = (await response.json()) as GeocodingResponse;
  return Array.isArray(result.features) ? result.features : [];
}

export async function searchAddresses(query: string): Promise<AddressLocation[]> {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return [];

  const params = new URLSearchParams({
    q: normalizedQuery,
    index: 'address',
    limit: '5',
  });
  const features = await fetchFeatures(`${GEOCODING_URL}/search?${params.toString()}`);

  return features.flatMap((feature) => {
    const coordinates = feature.geometry?.coordinates;
    const label = feature.properties?.label;
    const [lng, lat] = coordinates ?? [];
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [{ label, lat, lng }];
  });
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const cacheKey = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  const cachedAddress = reverseAddressCache.get(cacheKey);
  if (cachedAddress) return cachedAddress;

  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    index: 'address',
    limit: '1',
  });
  const request = fetchFeatures(`${GEOCODING_URL}/reverse?${params.toString()}`)
    .then((features) => features[0]?.properties?.label ?? null)
    .catch((error: unknown) => {
      reverseAddressCache.delete(cacheKey);
      throw error;
    });
  reverseAddressCache.set(cacheKey, request);
  return request;
}
