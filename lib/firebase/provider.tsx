"use client";

import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from "firebase/auth";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
} from "firebase/firestore";
import type { PublicUser, UserPlan, UserRole } from "@/lib/types";
import { auth, db, googleProvider } from "./client";
import { handleFirestoreError, OperationType } from "./errors";
import {
  ADMIN_EMAIL,
  DEFAULT_LIFETIME_PRICE,
  sanitizeString,
  VALIDATION_LIMITS,
} from "./validation";

export type AppPublicSettings = {
  shopeeUrl: string;
  lifetimePrice: number;
  whatsappNumber: string;
};

type FirebaseContextValue = {
  firebaseUser: FirebaseUser | null;
  profile: PublicUser | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  settings: AppPublicSettings;
  signInWithGoogle: () => Promise<PublicUser | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
};

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function tsToMs(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function mapProfile(id: string, data: Record<string, unknown>, emailVerified: boolean): PublicUser {
  const email = String(data.email ?? "");
  const isBootAdmin = emailVerified && email.toLowerCase() === ADMIN_EMAIL;
  const role: UserRole =
    data.role === "admin" || isBootAdmin ? "admin" : "user";
  return {
    id,
    email,
    name: String(data.name ?? ""),
    whatsapp: String(data.whatsapp ?? ""),
    role,
    plan: (data.plan as UserPlan) === "lifetime" ? "lifetime" : "free",
    status: data.status === "suspended" ? "suspended" : "active",
    createdAt: tsToMs(data.createdAt) ?? Date.now(),
    activatedAt: tsToMs(data.activatedAt),
    emailVerifiedAt: emailVerified ? (tsToMs(data.createdAt) ?? Date.now()) : null,
  };
}

async function ensureUserProfile(fbUser: FirebaseUser): Promise<PublicUser> {
  const userPath = `users/${fbUser.uid}`;
  const ref = doc(db, "users", fbUser.uid);
  const email = sanitizeString(fbUser.email, VALIDATION_LIMITS.EMAIL_MAX);
  const name = sanitizeString(
    fbUser.displayName || email.split("@")[0] || "Creator",
    VALIDATION_LIMITS.NAME_MAX,
  );
  const isBootAdmin =
    fbUser.emailVerified && email.toLowerCase() === ADMIN_EMAIL;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      return mapProfile(fbUser.uid, data, fbUser.emailVerified);
    }

    const newProfile = {
      uid: fbUser.uid,
      email,
      name,
      whatsapp: "",
      role: isBootAdmin ? "admin" : "user",
      plan: "free",
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      activatedAt: null,
      activatedBy: null,
      projectUpdatedAt: null,
    };
    await setDoc(ref, newProfile);
    const created = await getDoc(ref);
    if (created.exists()) {
      return mapProfile(
        fbUser.uid,
        created.data() as Record<string, unknown>,
        fbUser.emailVerified,
      );
    }
    return mapProfile(fbUser.uid, newProfile, fbUser.emailVerified);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

async function loadPublicSettings(): Promise<AppPublicSettings | null> {
  try {
    const snap = await getDoc(doc(db, "public_settings", "app"));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      shopeeUrl: typeof data.shopeeUrl === "string" ? data.shopeeUrl : "",
      lifetimePrice:
        typeof data.lifetimePrice === "number" && Number.isFinite(data.lifetimePrice)
          ? data.lifetimePrice
          : DEFAULT_LIFETIME_PRICE,
      whatsappNumber:
        typeof data.whatsappNumber === "string" ? data.whatsappNumber : "",
    };
  } catch (error) {
    console.warn("[settings] using defaults", error);
    return null;
  }
}

class FirebaseErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Firebase error" };
  }

  componentDidCatch(error: Error) {
    console.error("[FirebaseErrorBoundary]", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="grid min-h-screen place-items-center bg-paper p-6 text-ink">
          <div className="card max-w-md p-5 text-center">
            <h2 className="text-[16px] font-semibold">Terjadi gangguan koneksi data</h2>
            <p className="mt-2 text-[12px] text-muted">
              Muat ulang halaman untuk mencoba kembali.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn btn-primary mt-4"
            >
              Muat ulang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function FirebaseProvider({
  children,
  initialFallbackSettings,
}: {
  children: ReactNode;
  initialFallbackSettings?: Partial<AppPublicSettings>;
}) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppPublicSettings>({
    shopeeUrl: initialFallbackSettings?.shopeeUrl ?? "",
    lifetimePrice: initialFallbackSettings?.lifetimePrice ?? DEFAULT_LIFETIME_PRICE,
    whatsappNumber: initialFallbackSettings?.whatsappNumber ?? "",
  });

  const refreshSettings = useCallback(async () => {
    const loaded = await loadPublicSettings();
    if (loaded) setSettings(loaded);
  }, []);

  const refreshProfile = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      setProfile(null);
      return;
    }
    try {
      const next = await ensureUserProfile(current);
      setProfile(next);
    } catch (error) {
      console.error("[auth] failed to refresh profile", error);
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings]);

  useEffect(() => {
    let settled = false;
    const finishReady = () => {
      if (settled) return;
      settled = true;
      setAuthReady(true);
    };
    const fallbackTimer = window.setTimeout(finishReady, 3000);

    const unsubscribe = onAuthStateChanged(
      auth,
      (fbUser) => {
        setFirebaseUser(fbUser);
        if (!fbUser) {
          setProfile(null);
          finishReady();
          return;
        }
        void ensureUserProfile(fbUser)
          .then((next) => {
            setProfile(next);
          })
          .catch((error) => {
            console.error("[auth] profile sync failed", error);
            setProfile(null);
          })
          .finally(() => {
            finishReady();
          });
      },
      (error) => {
        console.error("[auth] state listener failed", error);
        setProfile(null);
        finishReady();
      },
    );
    return () => {
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const next = await ensureUserProfile(result.user);
      setFirebaseUser(result.user);
      setProfile(next);
      return next;
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String((error as { code: unknown }).code)
          : "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        return null;
      }
      console.error("[auth/google]", error);
      setAuthError("Gagal masuk dengan Google. Pastikan popup diizinkan.");
      return null;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
    setFirebaseUser(null);
    setProfile(null);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  return (
    <FirebaseErrorBoundary>
      <FirebaseContext.Provider
        value={{
          firebaseUser,
          profile,
          authReady,
          signingIn,
          authError,
          settings,
          signInWithGoogle,
          signOut,
          refreshProfile,
          refreshSettings,
          getIdToken,
        }}
      >
        {children}
      </FirebaseContext.Provider>
    </FirebaseErrorBoundary>
  );
}

export function useFirebase() {
  const value = useContext(FirebaseContext);
  if (!value) throw new Error("useFirebase must be used inside FirebaseProvider");
  return value;
}
