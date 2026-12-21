import { initializeApp, type FirebaseApp } from 'firebase/app';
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
  limit,
  onSnapshot,
  orderBy,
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

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function signInWithAccount(): Promise<User | null> {
  if (!auth) return null;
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

export async function signInAsGuest(): Promise<User | null> {
  if (!auth) return null;
  const result = await signInAnonymously(auth);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

function sanitizeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `item_${Date.now()}`;
}

export function subscribeSavedPlaces(
  userId: string,
  callback: (places: SavedPlace[]) => void
): () => void {
  if (!db) return () => {};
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

export async function savePlaceToFirestore(
  userId: string,
  place: Place,
  tag: SavedPlaceTag
): Promise<SavedPlace> {
  const id = sanitizeDocId(tag === 'home' || tag === 'work' ? tag : place.id);
  const record: SavedPlace = {
    id,
    name: place.name.slice(0, 200),
    subtitle: place.subtitle.slice(0, 400),
    coords: { lng: place.coords.lng, lat: place.coords.lat },
    ...(place.category ? { category: place.category.slice(0, 100) } : {}),
    tag,
    createdAt: Date.now(),
  };
  if (db) {
    await setDoc(doc(db, 'users', userId, 'savedPlaces', id), record);
  }
  return record;
}

export async function deleteSavedPlaceFromFirestore(userId: string, placeId: string): Promise<void> {
  if (!db) return;
  await deleteDoc(doc(db, 'users', userId, 'savedPlaces', placeId));
}

export function subscribeRecentSearches(
  userId: string,
  callback: (searches: RecentSearch[]) => void
): () => void {
  if (!db) return () => {};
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

export async function recordRecentSearch(
  userId: string,
  searchQuery: string,
  place?: Place
): Promise<void> {
  if (!db) return;
  const trimmed = searchQuery.trim().slice(0, 200);
  if (!trimmed) return;
  const id = sanitizeDocId(place?.id ?? trimmed.toLowerCase());
  const cleanPlace: Place | undefined = place
    ? {
        id: place.id.slice(0, 256),
        name: place.name.slice(0, 200),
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
