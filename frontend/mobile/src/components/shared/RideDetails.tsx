import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSession } from '../../auth/SessionContext';
import { getRideInfos } from '../../services/api';
import AddressLabel from './AddressLabel';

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
    : date.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
}

export default function RideDetails() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const rideId = typeof params.rideId === 'string' ? params.rideId : undefined;
  const userName = typeof params.userName === 'string' ? params.userName : '';
  const { session } = useSession();
  const [ride, setRide] = useState<Awaited<ReturnType<typeof getRideInfos>> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!rideId || !session?.token) {
      setError('Ce trajet ne peut pas être chargé.');
      setIsLoading(false);
      return;
    }

    let active = true;
    setIsLoading(true);
    setError('');
    getRideInfos(session.token, Number(rideId))
      .then((details) => {
        if (active) setRide(details);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Impossible de charger les détails du trajet.'
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [rideId, session?.token]);

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.content}>
        <Text style={styles.title}>Détails du trajet</Text>
        <View style={styles.rule} />

        {isLoading ? <ActivityIndicator size="large" color="#17473E" /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {ride ? (
          <>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Conducteur</Text>
              <Text style={styles.value}>{userName || `Conducteur #${ride.user_id}`}</Text>
              <Text style={styles.muted}>Trajet n° {ride.ride_id ?? rideId}</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Itinéraire et horaire</Text>
              <Text style={styles.label}>Départ</Text>
              <AddressLabel lat={ride.lat_start} lng={ride.lng_start} style={styles.value} />
              <Text style={styles.muted}>{formatRideDate(ride.ride_start)}</Text>
              <Text style={styles.label}>Arrivée</Text>
              <AddressLabel lat={ride.lat_end} lng={ride.lng_end} style={styles.value} />
              <Text style={styles.muted}>{formatRideDate(ride.ride_goal_time)}</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Informations pratiques</Text>
              <Text style={styles.value}>{RIDE_TYPES[ride.type] ?? 'Type non précisé'}</Text>
              <Text style={styles.label}>Arrêts intermédiaires : {ride.stops.length}</Text>
              {ride.stops.map((stop) => (
                <Text key={stop.stop_id} style={styles.muted}>
                  Arrêt {stop.stop_order} ·{' '}
                  <AddressLabel lat={stop.stop_lat} lng={stop.stop_lng} style={styles.muted} />
                </Text>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Contacter le conducteur</Text>
              {ride.user_tel ? (
                <Text style={styles.value}>{ride.user_tel}</Text>
              ) : (
                <Text style={styles.muted}>Aucun numéro de téléphone renseigné.</Text>
              )}
            </View>
          </>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <Text style={styles.backButtonText}>Retour à la carte</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 24, backgroundColor: '#F5F6F1' },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 14 },
  title: { color: '#17473E', fontSize: 28, fontWeight: '700', textAlign: 'center' },
  rule: { width: 52, height: 3, backgroundColor: '#C45C3C', alignSelf: 'center' },
  card: {
    padding: 18,
    gap: 7,
    borderWidth: 1,
    borderColor: '#D8DDD7',
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  sectionTitle: { color: '#17473E', fontSize: 17, fontWeight: '700', marginBottom: 3 },
  label: { color: '#455750', fontSize: 13, fontWeight: '600', marginTop: 4 },
  value: { color: '#1D302C', fontSize: 15 },
  muted: { color: '#64736D', fontSize: 13 },
  error: { color: '#A33D36', textAlign: 'center' },
  backButton: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#17473E',
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
  },
  backButtonText: { color: '#17473E', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.75 },
});
