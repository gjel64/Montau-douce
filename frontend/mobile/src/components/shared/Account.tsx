import { useEffect, useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSession } from '../../auth/SessionContext';
import AddressField from './AddressField';
import { reverseGeocode, type AddressLocation } from '../../services/geocoding';
import {
  deleteMyAccount,
  getMyInfos,
  updateMyInfos,
} from '../../services/api';

export default function Account() {
  const router = useRouter();
  const { session, signOut } = useSession();
  const [hasProfile, setHasProfile] = useState(false);
  const [name, setName] = useState('');
  const [tel, setTel] = useState('');
  const [address, setAddress] = useState('');
  const [location, setLocation] = useState<AddressLocation | null>(null);
  const [savedAddress, setSavedAddress] = useState('');
  const [savedLocation, setSavedLocation] = useState<AddressLocation | null>(null);
  const [ics, setIcs] = useState('');
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!session?.token) return;
    let active = true;

    getMyInfos(session.token)
      .then(async (profile) => {
        if (!active) return;
        setHasProfile(true);
        setName(profile.user_name);
        setTel(profile.user_tel);
        setIcs(profile.user_ics ?? '');
        if (profile.lat !== null && profile.lng !== null) {
          const currentLocation: AddressLocation = {
            label: '',
            lat: profile.lat,
            lng: profile.lng,
          };
          setLocation(currentLocation);
          setSavedLocation(currentLocation);
          try {
            const label = await reverseGeocode(profile.lat, profile.lng);
            if (active && label) {
              const resolvedLocation = { ...currentLocation, label };
              setAddress(label);
              setSavedAddress(label);
              setLocation(resolvedLocation);
              setSavedLocation(resolvedLocation);
            }
          } catch {
            if (active) setMessage('Adresse du profil non disponible; la position enregistrée est conservée.');
          }
        }
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : 'Impossible de charger le compte.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => { active = false; };
  }, [session?.token]);

  async function saveAccount() {
    if (!session?.token) return;
    if (!name.trim() || !tel.trim()) {
      setMessage('Le nom et le téléphone sont obligatoires.');
      return;
    }

    const addressChanged = address.trim() !== savedAddress.trim();
    if (addressChanged && address.trim() && !location) {
      setMessage('Recherche et sélectionne une adresse dans les suggestions.');
      return;
    }
    if (addressChanged && !address.trim() && savedLocation) {
      setMessage('Sélectionne une nouvelle adresse; la position du profil ne peut pas être effacée ici.');
      return;
    }
    const locationToSave = location ?? savedLocation;

    setIsSaving(true);
    setMessage('');
    try {
      await updateMyInfos(session.token, {
        user_name: name.trim(),
        user_tel: tel.trim(),
        user_ics: ics.trim(),
        ...(locationToSave ? { lat: locationToSave.lat, lng: locationToSave.lng } : {}),
      });
      setSavedAddress(address.trim());
      setSavedLocation(locationToSave);
      setMessage('Modifications enregistrées.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Impossible d’enregistrer les modifications.');
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteAccount() {
    if (!session?.token) return;
    setIsDeleting(true);
    setMessage('');
    try {
      await deleteMyAccount(session.token);
      signOut();
      router.replace('/sign-in');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Impossible de supprimer le compte.');
      setIsDeleting(false);
      setConfirmDelete(false);
    }
  }

  function disconnect() {
    signOut();
    router.replace('/sign-in');
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.form}>
        <Text style={styles.title}>Mon compte</Text>
        {isLoading ? <Text style={styles.message}>Chargement...</Text> : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}
        {hasProfile ? (
          <>
            <View style={styles.field}>
              <Text style={styles.label}>Nom</Text>
              <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Nom" textAlign="center" />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Téléphone</Text>
              <TextInput style={styles.input} value={tel} onChangeText={setTel} placeholder="Téléphone" keyboardType="phone-pad" textAlign="center" />
            </View>
            <AddressField
              label="Adresse de départ habituelle"
              value={address}
              placeholder="Ex. 10 rue Victor Hugo, Bayonne"
              onChangeText={(text) => {
                setAddress(text);
                setLocation(null);
              }}
              onSelect={(selectedLocation) => {
                setAddress(selectedLocation.label);
                setLocation(selectedLocation);
              }}
            />
            <View style={styles.field}>
              <Text style={styles.label}>Calendrier ICS</Text>
              <TextInput style={styles.input} value={ics} onChangeText={setIcs} placeholder="Lien du calendrier" autoCapitalize="none" textAlign="center" />
            </View>
            <View style={styles.action}>
              <Button title={isSaving ? 'Enregistrement...' : 'Enregistrer'} onPress={saveAccount} disabled={isSaving} />
            </View>
            <View style={styles.action}>
              <Button title="Se déconnecter" onPress={disconnect} />
            </View>
            <Text style={styles.sectionTitle}>Suppression du compte</Text>
            {confirmDelete ? (
              <>
                <Text style={styles.message}>Cette action supprimera votre compte et les données associées. Elle est définitive.</Text>
                <View style={styles.action}>
                  <Button title={isDeleting ? 'Suppression...' : 'Confirmer la suppression'} onPress={deleteAccount} disabled={isDeleting} color="#b00020" />
                </View>
                <View style={styles.action}>
                  <Button title="Annuler" onPress={() => setConfirmDelete(false)} disabled={isDeleting} />
                </View>
              </>
            ) : (
              <View style={styles.action}>
                <Button title="Supprimer mon compte" onPress={() => setConfirmDelete(true)} color="#b00020" />
              </View>
            )}
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    alignItems: 'center',
    padding: 20,
  },
  form: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: 14,
    paddingVertical: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  field: {
    width: '100%',
    gap: 6,
  },
  label: {
    textAlign: 'center',
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 12,
  },
  input: {
    width: '100%',
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#999',
    borderRadius: 6,
    paddingHorizontal: 10,
  },
  action: {
    width: '100%',
    marginTop: 4,
  },
  message: {
    textAlign: 'center',
  },
});