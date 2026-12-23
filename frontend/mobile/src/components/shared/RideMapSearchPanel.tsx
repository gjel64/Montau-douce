import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AddressField from './AddressField';
import type { AddressLocation } from '../../services/geocoding';
import type { RideMapFilters } from '../../services/rideMapSearch';

interface RideMapSearchPanelProps {
  onSearch: (filters: RideMapFilters) => Promise<number>;
  onReset: () => void;
  onOpen: () => void;
}

const RADIUS_OPTIONS = [500, 1000, 2000, 5000];

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

export default function RideMapSearchPanel({
  onSearch,
  onReset,
  onOpen,
}: RideMapSearchPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [departureAddress, setDepartureAddress] = useState('');
  const [departure, setDeparture] = useState<AddressLocation | null>(null);
  const [arrivalAddress, setArrivalAddress] = useState('');
  const [arrival, setArrival] = useState<AddressLocation | null>(null);
  const [departureDate, setDepartureDate] = useState('');
  const [radius, setRadius] = useState(2000);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState('');
  const [resultCount, setResultCount] = useState<number | null>(null);

  function reset() {
    setDepartureAddress('');
    setDeparture(null);
    setArrivalAddress('');
    setArrival(null);
    setDepartureDate('');
    setRadius(2000);
    setError('');
    setResultCount(null);
    onReset();
  }

  async function search() {
    if ((departureAddress.trim() && !departure) || (arrivalAddress.trim() && !arrival)) {
      setError('Sélectionne les adresses dans les suggestions avant de rechercher.');
      return;
    }
    if (departureDate && !isValidDate(departureDate)) {
      setError('Saisis une date valide au format AAAA-MM-JJ.');
      return;
    }

    setIsSearching(true);
    setError('');
    try {
      const count = await onSearch({ departure, arrival, departureDate, radius });
      setResultCount(count);
      setIsExpanded(false);
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Impossible de filtrer les trajets.'
      );
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <View style={styles.position}>
      {isExpanded ? (
        <View style={styles.panel}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Rechercher sur la carte</Text>
              {resultCount !== null ? (
                <Text style={styles.subtitle}>{resultCount} trajet(s) trouvé(s)</Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fermer les filtres"
              onPress={() => setIsExpanded(false)}
              style={styles.closeButton}
            >
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>
          <ScrollView
            style={styles.fields}
            contentContainerStyle={styles.fieldsContent}
            keyboardShouldPersistTaps="handled"
          >
            <AddressField
              label="Départ"
              value={departureAddress}
              placeholder="Ville ou adresse de départ"
              onChangeText={(text) => {
                setDepartureAddress(text);
                setDeparture(null);
              }}
              onSelect={(location) => {
                setDepartureAddress(location.label);
                setDeparture(location);
              }}
            />
            <AddressField
              label="Arrivée"
              value={arrivalAddress}
              placeholder="Ville ou adresse d’arrivée"
              onChangeText={(text) => {
                setArrivalAddress(text);
                setArrival(null);
              }}
              onSelect={(location) => {
                setArrivalAddress(location.label);
                setArrival(location);
              }}
            />
            <View style={styles.field}>
              <Text style={styles.label}>Date de départ (facultative)</Text>
              <TextInput
                accessibilityLabel="Date de départ"
                style={styles.dateInput}
                value={departureDate}
                onChangeText={setDepartureDate}
                placeholder="AAAA-MM-JJ"
                placeholderTextColor="#8B9993"
                keyboardType="numbers-and-punctuation"
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Rayon autour des adresses</Text>
              <View style={styles.radiusOptions}>
                {RADIUS_OPTIONS.map((option) => (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: radius === option }}
                    onPress={() => setRadius(option)}
                    style={[styles.radiusButton, radius === option && styles.radiusButtonSelected]}
                  >
                    <Text
                      style={[
                        styles.radiusText,
                        radius === option && styles.radiusTextSelected,
                      ]}
                    >
                      {option >= 1000 ? `${option / 1000} km` : `${option} m`}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                onPress={reset}
                disabled={isSearching}
                style={({ pressed }) => [styles.resetButton, pressed && styles.pressed]}
              >
                <Text style={styles.resetText}>Effacer</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void search()}
                disabled={isSearching}
                style={({ pressed }) => [
                  styles.searchButton,
                  pressed && styles.pressed,
                  isSearching && styles.disabled,
                ]}
              >
                <Text style={styles.searchText}>
                  {isSearching ? 'Recherche…' : 'Afficher les trajets'}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onOpen();
            setIsExpanded(true);
          }}
          style={({ pressed }) => [styles.collapsedBar, pressed && styles.pressed]}
        >
          <View style={styles.searchIcon}>
            <Text style={styles.searchIconText}>⌕</Text>
          </View>
          <View style={styles.collapsedText}>
            <Text style={styles.collapsedTitle}>Rechercher un trajet</Text>
            <Text style={styles.collapsedSubtitle}>
              Départ · Arrivée · Date{resultCount !== null ? ` · ${resultCount} résultat(s)` : ''}
            </Text>
          </View>
          <Text style={styles.filterLabel}>Filtres</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  position: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    zIndex: 1100,
    elevation: 20,
    alignItems: 'center',
  },
  panel: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '75%',
    overflow: 'hidden',
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  header: {
    minHeight: 58,
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E4E8E2',
  },
  title: { color: '#17473E', fontSize: 17, fontWeight: '700' },
  subtitle: { color: '#64736D', fontSize: 12, marginTop: 2 },
  closeButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#64736D', fontSize: 25, lineHeight: 28 },
  fields: { flexShrink: 1 },
  fieldsContent: { padding: 16, gap: 12 },
  field: { gap: 6 },
  label: { color: '#1D302C', fontSize: 14, fontWeight: '600' },
  dateInput: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#C9D0C8',
    borderRadius: 6,
    paddingHorizontal: 12,
    backgroundColor: '#FAFBF9',
    color: '#1D302C',
    fontSize: 15,
  },
  radiusOptions: { flexDirection: 'row', gap: 8 },
  radiusButton: {
    flex: 1,
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#C9D0C8',
    borderRadius: 6,
    backgroundColor: '#FAFBF9',
  },
  radiusButtonSelected: { backgroundColor: '#17473E', borderColor: '#17473E' },
  radiusText: { color: '#1D302C', fontSize: 13, fontWeight: '500' },
  radiusTextSelected: { color: '#FFFFFF', fontWeight: '700' },
  error: { color: '#A33D36', fontSize: 13 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 2 },
  resetButton: {
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#17473E',
    borderRadius: 7,
    paddingHorizontal: 16,
  },
  resetText: { color: '#17473E', fontSize: 14, fontWeight: '600' },
  searchButton: {
    flex: 1,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 7,
    backgroundColor: '#17473E',
    paddingHorizontal: 12,
  },
  searchText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.55 },
  collapsedBar: {
    width: '100%',
    maxWidth: 560,
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 7,
  },
  searchIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: '#E7EFEA',
  },
  searchIconText: { color: '#17473E', fontSize: 25, lineHeight: 29 },
  collapsedText: { flex: 1, gap: 2 },
  collapsedTitle: { color: '#17473E', fontSize: 14, fontWeight: '700' },
  collapsedSubtitle: { color: '#64736D', fontSize: 12 },
  filterLabel: { color: '#17473E', fontSize: 13, fontWeight: '700' },
  pressed: { opacity: 0.78 },
});
