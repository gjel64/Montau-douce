import { getRideInfos, type Ride, type RideInfos } from './api';
import type { AddressLocation } from './geocoding';

export interface RideMapFilters {
  departure: AddressLocation | null;
  arrival: AddressLocation | null;
  departureDate: string;
  radius: number;
}

function getDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLat = radians(lat2 - lat1);
  const deltaLng = radians(lng2 - lng1);
  const distance =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(radians(lat1)) *
      Math.cos(radians(lat2)) *
      Math.sin(deltaLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(distance), Math.sqrt(1 - distance));
}

function getLocalDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function loadRideDates(token: string, rides: Ride[]) {
  const results: Array<{ ride: Ride; details: RideInfos }> = [];
  let nextIndex = 0;
  const workerCount = Math.min(5, rides.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < rides.length) {
        const index = nextIndex++;
        const ride = rides[index];
        const details = await getRideInfos(token, ride.ride_id);
        results[index] = { ride, details };
      }
    })
  );

  return results;
}

export async function filterRidesForMap(
  token: string,
  rides: Ride[],
  filters: RideMapFilters
): Promise<Ride[]> {
  const nearbyRides = rides.filter((ride) => {
    const departureIsNearby =
      !filters.departure ||
      getDistanceMeters(
        ride.lat_start,
        ride.lng_start,
        filters.departure.lat,
        filters.departure.lng
      ) <= filters.radius;
    const arrivalIsNearby =
      !filters.arrival ||
      getDistanceMeters(
        ride.lat_end,
        ride.lng_end,
        filters.arrival.lat,
        filters.arrival.lng
      ) <= filters.radius;

    return departureIsNearby && arrivalIsNearby;
  });

  if (!filters.departureDate) return nearbyRides;

  const ridesWithDetails = await loadRideDates(token, nearbyRides);
  return ridesWithDetails
    .filter(({ details }) => getLocalDate(details.ride_start) === filters.departureDate)
    .map(({ ride }) => ride);
}
