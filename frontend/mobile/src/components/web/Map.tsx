import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';
import { useRouter } from 'expo-router';
import { useSession } from '../../auth/SessionContext';
import { getRides, getRideInfos, Ride } from '../../services/api';
import AddressLabel from '../shared/AddressLabel';
import RideMapSearchPanel from '../shared/RideMapSearchPanel';
import { filterRidesForMap, type RideMapFilters } from '../../services/rideMapSearch';

const RIDE_TYPES: Record<number, string> = {
  0: 'Voiture',
  1: 'Vélo',
  2: 'Bus',
  3: 'À pied',
};

function formatRideDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

const icon = L.icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

const DEFAULT_POSITION: [number, number] = [43.4929, -1.4748]; // Bayonne

function Recenter({ position }: { position: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(position, 14);
  }, [position, map]);
  return null;
}

export default function Map() {
  const { session } = useSession();
  const [position, setPosition] = useState<[number, number] | null>(null);
  const [rides, setRides] = useState<Ride[]>([]);
  const [allRides, setAllRides] = useState<Ride[]>([]);
  const [isLoadingRides, setIsLoadingRides] = useState(true);
  const [selectedRide, setSelectedRide] = useState<Ride | null>(null);
  const [rideDetails, setRideDetails] = useState<Awaited<ReturnType<typeof getRideInfos>> | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const router = useRouter();

  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => setPosition([pos.coords.latitude, pos.coords.longitude]),
      (err) => console.warn('Géolocalisation refusée :', err.message)
    );
  }, []);

  useEffect(() => {
    if (!session?.token) return;

    let active = true;
    getRides(session.token)
      .then((loadedRides) => {
        if (active) {
          setAllRides(loadedRides);
          setRides(loadedRides);
        }
      })
      .catch((e) => console.warn('getRides a échoué :', e))
      .finally(() => {
        if (active) setIsLoadingRides(false);
      });

    return () => {
      active = false;
    };
  }, [session?.token]);

  async function searchMapRides(filters: RideMapFilters) {
    if (!session?.token) throw new Error('Tu dois être connecté pour rechercher des trajets.');
    const filteredRides = await filterRidesForMap(session.token, allRides, filters);
    setRides(filteredRides);
    setSelectedRide(null);
    return filteredRides.length;
  }

  function resetMapSearch() {
    setRides(allRides);
    setSelectedRide(null);
  }

  useEffect(() => {
    if (!selectedRide || !session?.token) {
      setRideDetails(null);
      setDetailsLoading(false);
      return;
    }

    let active = true;
    setRideDetails(null);
    setDetailsError('');
    setDetailsLoading(true);
    getRideInfos(session.token, selectedRide.ride_id)
      .then((details) => {
        if (active) setRideDetails(details);
      })
      .catch((error: unknown) => {
        if (active) {
          setDetailsError(
            error instanceof Error ? error.message : 'Impossible de charger les détails du trajet.'
          );
        }
      })
      .finally(() => {
        if (active) setDetailsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedRide, session?.token]);

  return (
    <>
      {/* Le CSS de Leaflet est obligatoire */}
      <link
        rel="stylesheet"
        href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
      />
      <View style={styles.container}>
      <MapContainer
        center={position ?? DEFAULT_POSITION}
        zoom={13}
        style={{ height: '100%', width: '100%', zIndex: 0 }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {position && (
          <>
            <Marker position={position} icon={icon}>
              <Popup>Tu es ici</Popup>
            </Marker>
            <Recenter position={position} />
          </>
        )}

        {rides.map((r) => {
          const path: [number, number][] = [
            [r.lat_start, r.lng_start],
            [r.lat_end, r.lng_end],
          ];
          const isSelected = selectedRide?.ride_id === r.ride_id;
          return (
            <React.Fragment key={r.ride_id}>
              <Marker position={path[0]} icon={icon} eventHandlers={{ click: () => setSelectedRide(r) }}>
                <Popup>
                  <div style={{ minWidth: 210, fontFamily: 'sans-serif' }}>
                    <strong style={{ color: '#17473E' }}>
                      {r.user_name ?? `Trajet #${r.ride_id}`}
                    </strong>
                    {isSelected && detailsLoading ? <p>Chargement des détails...</p> : null}
                    {isSelected && detailsError ? (
                      <p style={{ color: '#A33D36' }}>{detailsError}</p>
                    ) : null}
                    {isSelected && rideDetails ? (
                      <>
                        <p style={{ margin: '8px 0 4px' }}>
                          {RIDE_TYPES[rideDetails.type] ?? 'Trajet'}
                        </p>
                        <p style={{ margin: '4px 0' }}>
                          Départ : {formatRideDate(rideDetails.ride_start)}
                        </p>
                        <p style={{ margin: '4px 0 10px' }}>
                          Arrivée prévue : {formatRideDate(rideDetails.ride_goal_time)}
                        </p>
                        <p style={{ margin: '4px 0 10px' }}>
                          {rideDetails.stops.length} arrêt(s) intermédiaire(s)
                        </p>
                        <div style={{ marginBottom: 8 }}>
                          Départ : <AddressLabel lat={rideDetails.lat_start} lng={rideDetails.lng_start} />
                          <br />
                          Arrivée : <AddressLabel lat={rideDetails.lat_end} lng={rideDetails.lng_end} />
                        </div>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        router.push({
                          pathname: '/ride-details',
                          params: { rideId: String(r.ride_id), userName: r.user_name ?? '' },
                        })
                      }
                      style={{
                        border: 0,
                        borderRadius: 6,
                        padding: '9px 12px',
                        color: '#FFFFFF',
                        backgroundColor: '#17473E',
                        cursor: 'pointer',
                      }}
                    >
                      Détails du trajet
                    </button>
                  </div>
                </Popup>
              </Marker>
              <Marker
                position={path[path.length - 1]}
                icon={icon}
                eventHandlers={{ click: () => setSelectedRide(r) }}
              >
                <Popup>
                  <div style={{ minWidth: 210, fontFamily: 'sans-serif' }}>
                    <strong style={{ color: '#17473E' }}>
                      {r.user_name ?? `Trajet #${r.ride_id}`}
                    </strong>
                    {isSelected && detailsLoading ? <p>Chargement des détails...</p> : null}
                    {isSelected && rideDetails ? (
                      <>
                        <p style={{ margin: '8px 0 4px' }}>
                          {RIDE_TYPES[rideDetails.type] ?? 'Trajet'} ·{' '}
                          {formatRideDate(rideDetails.ride_start)}
                        </p>
                        <p style={{ margin: '4px 0 10px' }}>
                          Arrivée prévue : {formatRideDate(rideDetails.ride_goal_time)}
                        </p>
                        <div style={{ marginBottom: 8 }}>
                          Départ : <AddressLabel lat={rideDetails.lat_start} lng={rideDetails.lng_start} />
                          <br />
                          Arrivée : <AddressLabel lat={rideDetails.lat_end} lng={rideDetails.lng_end} />
                        </div>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        router.push({
                          pathname: '/ride-details',
                          params: { rideId: String(r.ride_id), userName: r.user_name ?? '' },
                        })
                      }
                      style={{
                        border: 0,
                        borderRadius: 6,
                        padding: '9px 12px',
                        color: '#FFFFFF',
                        backgroundColor: '#17473E',
                        cursor: 'pointer',
                      }}
                    >
                      Détails du trajet
                    </button>
                  </div>
                </Popup>
              </Marker>
              <Polyline positions={path} />
            </React.Fragment>
          );
        })}
      </MapContainer>
      {!isLoadingRides ? (
        <RideMapSearchPanel
          onSearch={searchMapRides}
          onReset={resetMapSearch}
          onOpen={() => setSelectedRide(null)}
        />
      ) : null}
      </View>
    </>
  );
}

const styles = {
  container: { flex: 1, position: 'relative' as const },
};