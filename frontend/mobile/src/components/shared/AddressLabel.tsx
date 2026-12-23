import { useEffect, useState } from 'react';
import { StyleProp, StyleSheet, Text, TextStyle } from 'react-native';
import { reverseGeocode } from '../../services/geocoding';

interface AddressLabelProps {
  lat: number;
  lng: number;
  style?: StyleProp<TextStyle>;
}

export default function AddressLabel({ lat, lng, style }: AddressLabelProps) {
  const [address, setAddress] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setAddress('');
    setError(false);
    reverseGeocode(lat, lng)
      .then((result) => {
        if (active) {
          setAddress(result ?? '');
          setError(!result);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [lat, lng]);

  const fallback = `(${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  const label = address || (error ? `Adresse indisponible · ${fallback}` : 'Recherche de l’adresse…');

  return <Text style={[styles.text, style]}>{label}</Text>;
}

const styles = StyleSheet.create({
  text: { color: '#64736D', fontSize: 13 },
});
