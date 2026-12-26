import type { User } from 'firebase/auth';
import type { Place, RecentSearch, SavedPlace, SavedPlaceTag } from '../types/map';

export const isFirebaseConfigured = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY &&
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN &&
    import.meta.env.VITE_FIREBASE_PROJECT_ID &&
    import.meta.env.VITE_FIREBASE_APP_ID
);

let clientPromise: Promise<typeof import('./firebaseClient')> | null = null;
function loadClient(): Promise<typeof import('./firebaseClient')> {
  if (!clientPromise) {
    clientPromise = import('./firebaseClient');
  }
  return clientPromise;
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  if (!isFirebaseConfigured) {
    callback(null);
    return () => {};
  }
  let unsub: (() => void) | null = null;
  let cancelled = false;
  void loadClient().then((mod) => {
    if (cancelled) return;
    unsub = mod.subscribeAuthImpl(callback);
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

export async function signInWithAccount(): Promise<User | null> {
  if (!isFirebaseConfigured) return null;
  const mod = await loadClient();
  return mod.signInWithAccountImpl();
}

export async function signInAsGuest(): Promise<User | null> {
  if (!isFirebaseConfigured) return null;
  const mod = await loadClient();
  return mod.signInAsGuestImpl();
}

export async function signOutUser(): Promise<void> {
  if (!isFirebaseConfigured) return;
  const mod = await loadClient();
  await mod.signOutUserImpl();
}

export function subscribeSavedPlaces(
  userId: string,
  callback: (places: SavedPlace[]) => void
): () => void {
  if (!isFirebaseConfigured) return () => {};
  let unsub: (() => void) | null = null;
  let cancelled = false;
  void loadClient().then((mod) => {
    if (cancelled) return;
    unsub = mod.subscribeSavedPlacesImpl(userId, callback);
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

export async function savePlaceToFirestore(
  userId: string,
  place: Place,
  tag: SavedPlaceTag
): Promise<SavedPlace> {
  if (!isFirebaseConfigured) {
    const id = (tag === 'home' || tag === 'work' ? tag : place.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    return {
      id,
      name: place.name.slice(0, 200),
      subtitle: place.subtitle.slice(0, 400),
      coords: { lng: place.coords.lng, lat: place.coords.lat },
      ...(place.category ? { category: place.category.slice(0, 100) } : {}),
      tag,
      createdAt: Date.now(),
    };
  }
  const mod = await loadClient();
  return mod.savePlaceToFirestoreImpl(userId, place, tag);
}

export async function deleteSavedPlaceFromFirestore(userId: string, placeId: string): Promise<void> {
  if (!isFirebaseConfigured) return;
  const mod = await loadClient();
  await mod.deleteSavedPlaceFromFirestoreImpl(userId, placeId);
}

export function subscribeRecentSearches(
  userId: string,
  callback: (searches: RecentSearch[]) => void
): () => void {
  if (!isFirebaseConfigured) return () => {};
  let unsub: (() => void) | null = null;
  let cancelled = false;
  void loadClient().then((mod) => {
    if (cancelled) return;
    unsub = mod.subscribeRecentSearchesImpl(userId, callback);
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

export async function recordRecentSearch(
  userId: string,
  searchQuery: string,
  place?: Place
): Promise<void> {
  if (!isFirebaseConfigured) return;
  const mod = await loadClient();
  await mod.recordRecentSearchImpl(userId, searchQuery, place);
}
