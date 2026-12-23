import React from "react";
import { FileSpreadsheet, Search, Sparkles, AlertCircle, Loader2 } from "lucide-react";

interface ConnectGoogleScreenProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  existingEmail?: string | null;
}

export const ConnectGoogleScreen: React.FC<ConnectGoogleScreenProps> = ({
  onSignIn,
  isSigningIn,
  notice,
  existingEmail,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-7 sm:p-9 space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-medium text-teal-800 tracking-wide">
            কাপড়ের খাতা ও গজ রেজিস্টার
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display leading-snug">
            খাতা হিসাব ও Google Sheets সংযোগ
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            আপনার যেকোনো Gmail অ্যাকাউন্ট দিয়ে সাইন ইন করে প্রতিদিনের হাতে লেখা খাতার হিসাব Google Sheets-এ সংরক্ষণ করুন।
          </p>
        </div>

        <div className="border-y border-slate-200 py-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                বাংলা হাতের লেখা পড়া ও সংশোধন শিক্ষা
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                খাতার ছবি পড়ার পর নাম বা কালার এডিট করলে অ্যাপ তা মনে রাখে এবং পরের বার আরও নিখুঁতভাবে পড়ে।
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                সরাসরি Google Sheets-এ সংরক্ষণ
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                প্রতিটি Gmail অ্যাকাউন্টের জন্য আলাদা শিট তৈরি হয়ে প্রতিদিনকার পার্টি, সিরিয়াল, কালার ও বান্ডিলের হিসাব জমা থাকবে।
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
              <Search className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                পার্টি বা সিরিয়াল নাম্বার দিয়ে তাৎক্ষণিক সার্চ
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                নাম লিখলে ওই পার্টির সব হিসাব এবং সিরিয়াল নাম্বার লিখলে নির্দিষ্ট এন্ট্রি সাথে সাথেই দেখতে পাবেন।
              </p>
            </div>
          </div>
        </div>

        {existingEmail && !notice && (
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
            আগে <span className="font-semibold text-slate-900">{existingEmail}</span> দিয়ে সাইন ইন করা ছিল। চালিয়ে যেতে বা অন্য যেকোনো মেইল বেছে নিতে নিচের বাটনে ক্লিক করুন।
          </div>
        )}

        {notice && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="w-full flex items-center justify-center gap-3 px-5 py-3 rounded-lg bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-300 text-slate-800 font-medium text-sm transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            {isSigningIn ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-teal-700" aria-hidden="true" />
                <span>Google অ্যাকাউন্ট সংযুক্ত হচ্ছে...</span>
              </>
            ) : (
              <>
                <svg
                  className="w-5 h-5 shrink-0"
                  viewBox="0 0 48 48"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>Sign in with Google</span>
              </>
            )}
          </button>

          <p className="text-[11px] text-slate-500 text-center leading-relaxed">
            যেকোনো Gmail অ্যাকাউন্ট ব্যবহার করতে পারবেন। অনুমতি ছাড়া কোনো ডেটা পরিবর্তন হবে না।
          </p>
        </div>
      </div>
    </div>
  );
};
