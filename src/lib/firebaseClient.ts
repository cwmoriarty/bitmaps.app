import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import type { Place, RecentSearch, SavedPlace, SavedPlaceTag } from '../types/map';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

function ensureInitialized(): boolean {
  if (app && auth && db) return true;
  if (!firebaseConfig.apiKey || !firebaseConfig.authDomain || !firebaseConfig.projectId || !firebaseConfig.appId) {
    return false;
  }
  app = initializeApp(firebaseConfig);
  const appCheckKey = import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY as string | undefined;
  if (appCheckKey) {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(appCheckKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // Ignore App Check initialization errors in unsupported environments
    }
  }
  auth = getAuth(app);
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    // Fallback cleanly in private browsing or already-initialized hot-reload contexts
    db = getFirestore(app);
  }
  return true;
}

export function subscribeAuthImpl(callback: (user: User | null) => void): () => void {
  if (!ensureInitialized() || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function signInWithAccountImpl(): Promise<User | null> {
  if (!ensureInitialized() || !auth) return null;
  const provider = new GoogleAuthProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function signInAsGuestImpl(): Promise<User | null> {
  if (!ensureInitialized() || !auth) return null;
  const result = await signInAnonymously(auth);
  return result.user;
}

export async function signOutUserImpl(): Promise<void> {
  if (!ensureInitialized() || !auth) return;
  await signOut(auth);
}

function sanitizeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `item_${Date.now()}`;
}

export function subscribeSavedPlacesImpl(
  userId: string,
  callback: (places: SavedPlace[]) => void
): () => void {
  if (!ensureInitialized() || !db) return () => {};
  const q = query(
    collection(db, 'users', userId, 'savedPlaces'),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as SavedPlace);
      callback(items);
    },
    (err) => {
      console.warn('[Firestore savedPlaces]', err.message);
    }
  );
}

export async function savePlaceToFirestoreImpl(
  userId: string,
  place: Place,
  tag: SavedPlaceTag
): Promise<SavedPlace> {
  const id = sanitizeDocId(tag === 'home' || tag === 'work' ? tag : place.id);
  const record: SavedPlace = {
    id,
    name: (place.name.trim() || 'Saved Place').slice(0, 200),
    subtitle: place.subtitle.slice(0, 400),
    coords: { lng: place.coords.lng, lat: place.coords.lat },
    ...(place.category ? { category: place.category.slice(0, 100) } : {}),
    tag,
    createdAt: Date.now(),
  };
  if (ensureInitialized() && db) {
    await setDoc(doc(db, 'users', userId, 'savedPlaces', id), record);
  }
  return record;
}

export async function deleteSavedPlaceFromFirestoreImpl(userId: string, placeId: string): Promise<void> {
  if (!ensureInitialized() || !db) return;
  await deleteDoc(doc(db, 'users', userId, 'savedPlaces', placeId));
}

export function subscribeRecentSearchesImpl(
  userId: string,
  callback: (searches: RecentSearch[]) => void
): () => void {
  if (!ensureInitialized() || !db) return () => {};
  const q = query(
    collection(db, 'users', userId, 'recentSearches'),
    orderBy('searchedAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as RecentSearch);
      callback(items);
    },
    (err) => {
      console.warn('[Firestore recentSearches]', err.message);
    }
  );
}

export async function recordRecentSearchImpl(
  userId: string,
  searchQuery: string,
  place?: Place
): Promise<void> {
  if (!ensureInitialized() || !db) return;
  const trimmed = searchQuery.trim().slice(0, 200);
  if (!trimmed) return;
  const id = sanitizeDocId(place?.id ?? trimmed.toLowerCase());
  const cleanPlace: Place | undefined = place
    ? {
        id: place.id.slice(0, 256),
        name: (place.name.trim() || 'Saved Place').slice(0, 200),
        subtitle: place.subtitle.slice(0, 400),
        coords: { lng: place.coords.lng, lat: place.coords.lat },
        ...(typeof place.category === 'string' && place.category.length > 0
          ? { category: place.category.slice(0, 100) }
          : {}),
      }
    : undefined;
  const record: RecentSearch = {
    id,
    query: trimmed,
    ...(cleanPlace ? { place: cleanPlace } : {}),
    searchedAt: Date.now(),
  };
  await setDoc(doc(db, 'users', userId, 'recentSearches', id), record);
}
