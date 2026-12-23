import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  signInWithPopup,
  reauthenticateWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Keep Firebase user session persisted across mobile Chrome reloads/reopens until explicit sign-out
const persistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback to default browser persistence if restricted
});

export const SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
];

function createGoogleProvider(options?: {
  forceConsent?: boolean;
  loginHint?: string | null;
  selectAccount?: boolean;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  SCOPES.forEach((scope) => provider.addScope(scope));

  const customParams: Record<string, string> = {};
  if (options?.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  if (options?.forceConsent) {
    customParams.prompt = options?.selectAccount ? "consent select_account" : "consent";
  } else if (options?.selectAccount) {
    customParams.prompt = "select_account";
  }

  if (Object.keys(customParams).length > 0) {
    provider.setCustomParameters(customParams);
  }
  return provider;
}

let isSigningIn = false;
// OAuth access token stays strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export const initAuth = (
  onSessionChange: (user: User | null, token: string | null) => void
) => {
  let active = true;
  let unsubscribeAuth = () => {};

  void persistenceReady.finally(() => {
    if (!active) return;
    unsubscribeAuth = onAuthStateChanged(auth, (user: User | null) => {
      if (!active) return;
      if (user) {
        if (!isSigningIn) {
          onSessionChange(user, cachedAccessToken);
        }
      } else {
        cachedAccessToken = null;
        onSessionChange(null, null);
      }
    });
  });

  return () => {
    active = false;
    unsubscribeAuth();
  };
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
    case "auth/user-mismatch":
      return "ভিন্ন মেইল নির্বাচিত হয়েছে। অনুগ্রহ করে বর্তমান মেইল দিয়ে চেষ্টা করুন অথবা সাইন আউট করে নতুন মেইল দিন।";
    default: {
      const msg = error instanceof Error ? error.message : "";
      const lower = msg.toLowerCase();
      if (lower.includes("access_denied") || lower.includes("verification")) {
        return "নতুন Gmail টি Google OAuth টেস্টার তালিকায় যুক্ত না থাকায় Google লগইন ব্লক করেছে। Google Cloud Console > Audience (OAuth consent screen)-এ গিয়ে অ্যাপটি Publish করুন অথবা Test users-এ ওই Gmail যোগ করুন।";
      }
      if (lower.includes("popup")) {
        return "লগইন পপ-আপ খোলা যায়নি। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।";
      }
      return "লগইন সম্পন্ন হয়নি। অন্য Gmail দিয়ে লগইন করতে Google Cloud Console-এ Test users-এ মেইলটি যোগ করুন বা অ্যাপটি Publish করুন।";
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
    await persistenceReady;
    const provider = createGoogleProvider({ forceConsent, selectAccount: true });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);

    if (!credential?.accessToken) {
      const retryProvider = createGoogleProvider({
        forceConsent: true,
        loginHint: result.user.email,
        selectAccount: false,
      });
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

export const reconnectGoogleSheet = async (
  emailHint?: string | null,
  forceConsent = false
): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    await persistenceReady;
    const currentUser = auth.currentUser;
    const provider = createGoogleProvider({
      forceConsent,
      loginHint: emailHint ?? currentUser?.email ?? undefined,
      selectAccount: false,
    });

    const result = currentUser
      ? await reauthenticateWithPopup(currentUser, provider)
      : await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);

    if (!credential?.accessToken) {
      const consentProvider = createGoogleProvider({
        forceConsent: true,
        loginHint: result.user.email,
        selectAccount: false,
      });
      const retryResult = currentUser
        ? await reauthenticateWithPopup(currentUser, consentProvider)
        : await signInWithPopup(auth, consentProvider);
      const retryCredential = GoogleAuthProvider.credentialFromResult(retryResult);
      if (!retryCredential?.accessToken) {
        throw new Error("Google Sheets সংযোগের অনুমতি পাওয়া যায়নি।");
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
