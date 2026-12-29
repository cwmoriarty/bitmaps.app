import type { User } from 'firebase/auth';
import type { Place, RecentSearch, SavedPlace, SavedPlaceTag } from '../types/map';

const AUTH_SESSION_HINT_KEY = 'bitmaps:auth-active';

export const isFirebaseConfigured = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY &&
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN &&
    import.meta.env.VITE_FIREBASE_PROJECT_ID &&
    import.meta.env.VITE_FIREBASE_APP_ID
);

function hasAuthHint(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(AUTH_SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function setAuthHint(active: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (active) localStorage.setItem(AUTH_SESSION_HINT_KEY, '1');
    else localStorage.removeItem(AUTH_SESSION_HINT_KEY);
  } catch {
    // Ignore storage errors in private browsing
  }
}

let clientPromise: Promise<typeof import('./firebaseClient')> | null = null;
const authListeners = new Set<(user: User | null) => void>();
let authInitialized = false;
let currentAuthUser: User | null = null;

function loadClient(): Promise<typeof import('./firebaseClient')> {
  if (!clientPromise) {
    clientPromise = import('./firebaseClient');
  }
  return clientPromise;
}

function startAuthBridge(): void {
  if (authInitialized || !isFirebaseConfigured) return;
  authInitialized = true;
  void loadClient().then((mod) => {
    mod.subscribeAuthImpl((nextUser) => {
      currentAuthUser = nextUser;
      setAuthHint(Boolean(nextUser));
      for (const listener of authListeners) {
        listener(nextUser);
      }
    });
  });
}

/**
 * Explicitly boots Firebase Auth + Firestore on demand (e.g. when the user opens
 * the Places/Account tab or initiates sign-in), keeping cold visits free of the
 * 201 KB Firebase SDK + reCAPTCHA v3 payload.
 */
export function activateFirebaseSession(): void {
  if (!isFirebaseConfigured) return;
  startAuthBridge();
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  if (!isFirebaseConfigured) {
    callback(null);
    return () => {};
  }
  authListeners.add(callback);
  if (authInitialized) {
    callback(currentAuthUser);
  } else if (hasAuthHint()) {
    // Only auto-load Firebase on cold boot for users with an existing signed-in session
    startAuthBridge();
  } else {
    callback(null);
  }
  return () => {
    authListeners.delete(callback);
  };
}

export async function signInWithAccount(): Promise<User | null> {
  if (!isFirebaseConfigured) return null;
  setAuthHint(true);
  startAuthBridge();
  const mod = await loadClient();
  const user = await mod.signInWithAccountImpl();
  if (!user) setAuthHint(false);
  return user;
}

export async function signInAsGuest(): Promise<User | null> {
  if (!isFirebaseConfigured) return null;
  setAuthHint(true);
  startAuthBridge();
  const mod = await loadClient();
  const user = await mod.signInAsGuestImpl();
  if (!user) setAuthHint(false);
  return user;
}

export async function signOutUser(): Promise<void> {
  setAuthHint(false);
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
