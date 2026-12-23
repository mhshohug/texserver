import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

export const SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
];

function createGoogleProvider(forceConsent = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  SCOPES.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({
    prompt: forceConsent ? "consent select_account" : "select_account",
  });
  return provider;
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (existingUser: User | null) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure(user);
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure(null);
    }
  });
};

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code || "")
      : "";

  switch (code) {
    case "auth/popup-closed-by-user":
      return "সাইন-ইন পপ-আপটি বন্ধ হয়ে গেছে। অনুগ্রহ করে আবার চেষ্টা করুন।";
    case "auth/cancelled-popup-request":
      return "আগের লগইন অনুরোধ বাতিল হয়েছে। অনুগ্রহ করে আবার ক্লিক করুন।";
    case "auth/popup-blocked":
      return "ব্রাউজারে পপ-আপ ব্লক করা আছে। অনুগ্রহ করে পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।";
    case "auth/network-request-failed":
      return "ইন্টারনেট সংযোগে সমস্যা হয়েছে। নেটওয়ার্ক যাচাই করে আবার চেষ্টা করুন।";
    case "auth/unauthorized-domain":
      return "এই ডোমেইনটি লগইনের জন্য অনুমোদিত নয়। অনুগ্রহ করে Firebase অনুমোদিত ডোমেইন পরীক্ষা করুন।";
    case "auth/user-disabled":
      return "এই Google অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।";
    case "auth/account-exists-with-different-credential":
      return "এই ইমেইলটি ভিন্ন লগইন পদ্ধতিতে যুক্ত আছে।";
    default: {
      const msg = error instanceof Error ? error.message : "";
      if (msg.toLowerCase().includes("popup")) {
        return "লগইন পপ-আপ খোলা যায়নি। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।";
      }
      return "লগইন সম্পন্ন হয়নি। অনুগ্রহ করে আপনার Google অ্যাকাউন্ট দিয়ে আবার চেষ্টা করুন।";
    }
  }
}

export const googleSignIn = async (
  forceConsent = false
): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const provider = createGoogleProvider(forceConsent);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);

    if (!credential?.accessToken) {
      // Retry once with explicit consent prompt if token wasn't attached on silent reuse
      const retryProvider = createGoogleProvider(true);
      const retryResult = await signInWithPopup(auth, retryProvider);
      const retryCredential = GoogleAuthProvider.credentialFromResult(retryResult);
      if (!retryCredential?.accessToken) {
        throw new Error("Google Sheets ব্যবহারের অনুমতি সম্পন্ন হয়নি। অনুগ্রহ করে অনুমতি দিন।");
      }
      cachedAccessToken = retryCredential.accessToken;
      return { user: retryResult.user, accessToken: cachedAccessToken };
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const clearCachedToken = () => {
  cachedAccessToken = null;
};

export const logout = async () => {
  cachedAccessToken = null;
  await auth.signOut();
};
