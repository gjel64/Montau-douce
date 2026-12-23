import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  searchAddresses,
  type AddressLocation,
} from '../../services/geocoding';

interface AddressFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  onChangeText: (value: string) => void;
  onSelect: (location: AddressLocation) => void;
}

export default function AddressField({
  label,
  value,
  placeholder,
  onChangeText,
  onSelect,
}: AddressFieldProps) {
  const [results, setResults] = useState<AddressLocation[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState('');

  async function search() {
    if (!value.trim()) {
      setError('Saisis une adresse à rechercher.');
      setResults([]);
      return;
    }

    setIsSearching(true);
    setError('');
    setResults([]);
    try {
      const addresses = await searchAddresses(value);
      setResults(addresses);
      if (addresses.length === 0) setError('Aucune adresse trouvée. Essaie une autre recherche.');
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Impossible de rechercher cette adresse.'
      );
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.searchRow}>
        <TextInput
          accessibilityLabel={label}
          style={styles.input}
          value={value}
          onChangeText={(text) => {
            onChangeText(text);
            setResults([]);
            setError('');
          }}
          placeholder={placeholder ?? 'Saisis une adresse'}
          placeholderTextColor="#8B9993"
          returnKeyType="search"
          onSubmitEditing={() => void search()}
        />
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
          <Text style={styles.searchButtonText}>Chercher</Text>
        </Pressable>
      </View>

      {isSearching ? <ActivityIndicator color="#17473E" /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {results.map((result) => (
        <Pressable
          key={`${result.label}-${result.lat}-${result.lng}`}
          accessibilityRole="button"
          onPress={() => {
            onSelect(result);
            setResults([]);
            setError('');
          }}
          style={({ pressed }) => [styles.result, pressed && styles.resultPressed]}
        >
          <Text style={styles.resultText}>{result.label}</Text>
        </Pressable>
      ))}
      <Text style={styles.attribution}>Adresses fournies par la Géoplateforme (IGN/BAN).</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', gap: 6 },
  label: { color: '#1D302C', fontSize: 14, fontWeight: '600' },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#C9D0C8',
    borderRadius: 6,
    paddingHorizontal: 12,
    backgroundColor: '#FAFBF9',
    color: '#1D302C',
    fontSize: 15,
  },
  searchButton: {
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 6,
    backgroundColor: '#17473E',
    paddingHorizontal: 12,
  },
  searchButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  error: { color: '#A33D36', fontSize: 13 },
  result: {
    borderWidth: 1,
    borderColor: '#D8DDD7',
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    padding: 10,
  },
  resultPressed: { backgroundColor: '#E7EFEA' },
  resultText: { color: '#1D302C', fontSize: 14 },
  attribution: { color: '#64736D', fontSize: 11 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
});
