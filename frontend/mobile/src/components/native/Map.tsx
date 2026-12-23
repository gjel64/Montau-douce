import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useSession } from '../../auth/SessionContext';
import { getPossibleRides, getRideInfos, Ride } from '../../services/api';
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

export default function Map() {
  const mapRef = useRef<MapView>(null);
  const [rides, setRides] = useState<Ride[]>([]);
  const [allRides, setAllRides] = useState<Ride[]>([]);
  const [isLoadingRides, setIsLoadingRides] = useState(true);
  const [selectedRide, setSelectedRide] = useState<Ride | null>(null);
  const [rideDetails, setRideDetails] = useState<Awaited<ReturnType<typeof getRideInfos>> | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const router = useRouter();
  const { session } = useSession();

  useEffect(() => {
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permission refusée',
          'Active la localisation dans les réglages pour voir ta position.'
        );
        return;
      }

      const loc = await Location.getCurrentPositionAsync({});

      mapRef.current?.animateToRegion(
        {
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        },
        1000
      );
    })();
  }, []);

  useEffect(() => {
    if (!session?.token) return;

    let isCurrent = true;
    getPossibleRides(session.token)
      .then((loadedRides) => {
        if (isCurrent) {
          setAllRides(loadedRides);
          setRides(loadedRides);
        }
      })
      .catch((e) => console.warn('getPossibleRides a échoué :', e))
      .finally(() => {
        if (isCurrent) setIsLoadingRides(false);
      });

    return () => {
      isCurrent = false;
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
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        showsUserLocation
        showsMyLocationButton
        initialRegion={{
          latitude: 43.4929, // Bayonne par défaut
          longitude: -1.4748,
          latitudeDelta: 0.05,
          longitudeDelta: 0.05,
        }}
      >
        {rides.map((r) => {
          const path = [
            { latitude: r.lat_start, longitude: r.lng_start },
            { latitude: r.lat_end, longitude: r.lng_end },
          ];
          return (
            <React.Fragment key={r.ride_id}>
              <Marker
                coordinate={path[0]}
                title={`Départ de ${r.user_name ?? `Trajet #${r.ride_id}`}`}
                onPress={() => setSelectedRide(r)}
              />
              <Marker
                coordinate={path[path.length - 1]}
                title="Arrivée"
                pinColor="green"
                onPress={() => setSelectedRide(r)}
              />
              <Polyline coordinates={path} strokeWidth={3} strokeColor="#208AEF" />
            </React.Fragment>
          );
        })}
      </MapView>
      {!isLoadingRides ? (
        <RideMapSearchPanel
          onSearch={searchMapRides}
          onReset={resetMapSearch}
          onOpen={() => setSelectedRide(null)}
        />
      ) : null}
      {selectedRide ? (
        <View style={styles.rideCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fermer les détails du trajet"
            onPress={() => setSelectedRide(null)}
            style={styles.closeButton}
          >
            <Text style={styles.closeButtonText}>×</Text>
          </Pressable>
          <Text style={styles.cardTitle}>
            {selectedRide.user_name ?? `Trajet #${selectedRide.ride_id}`}
          </Text>
          {detailsLoading ? <Text style={styles.cardText}>Chargement des détails...</Text> : null}
          {detailsError ? <Text style={styles.errorText}>{detailsError}</Text> : null}
          {rideDetails ? (
            <>
              <Text style={styles.cardText}>
                {RIDE_TYPES[rideDetails.type] ?? 'Trajet'} · Départ {formatRideDate(rideDetails.ride_start)}
              </Text>
              <Text style={styles.cardText}>
                Arrivée prévue {formatRideDate(rideDetails.ride_goal_time)} · {rideDetails.stops.length} arrêt(s)
              </Text>
              <Text style={styles.cardLabel}>Départ</Text>
              <AddressLabel lat={rideDetails.lat_start} lng={rideDetails.lng_start} style={styles.cardText} />
              <Text style={styles.cardLabel}>Arrivée</Text>
              <AddressLabel lat={rideDetails.lat_end} lng={rideDetails.lng_end} style={styles.cardText} />
            </>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: '/ride-details',
                params: {
                  rideId: String(selectedRide.ride_id),
                  userName: selectedRide.user_name ?? '',
                },
              })
            }
            style={({ pressed }) => [styles.detailsButton, pressed && styles.pressed]}
          >
            <Text style={styles.detailsButtonText}>Voir les détails du trajet</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1, zIndex: 0 },
  rideCard: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 94,
    padding: 18,
    paddingTop: 22,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 5,
    gap: 8,
  },
  closeButton: { position: 'absolute', right: 12, top: 8, zIndex: 1, padding: 4 },
  closeButtonText: { color: '#64736D', fontSize: 24, lineHeight: 26 },
  cardTitle: { color: '#17473E', fontSize: 18, fontWeight: '700', paddingRight: 28 },
  cardText: { color: '#455750', fontSize: 14 },
  cardLabel: { color: '#455750', fontSize: 13, fontWeight: '600' },
  errorText: { color: '#A33D36', fontSize: 13 },
  detailsButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 7,
    backgroundColor: '#17473E',
    marginTop: 4,
  },
  detailsButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.75 },
});