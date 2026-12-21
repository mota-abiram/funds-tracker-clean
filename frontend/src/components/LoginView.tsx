import React, { useState } from "react";
import { signInWithGoogle } from "../lib/supabaseAuth";
import { AlertCircle } from "lucide-react";

export const LoginView: React.FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setError(null);
    setIsLoading(true);
    try {
      await signInWithGoogle(); // redirects to Google, then back to this origin
    } catch (err: any) {
      const raw = err?.message || String(err);
      setError(
        raw.includes("Unsupported provider") || raw.includes("provider is not enabled")
          ? "Google Sign-In is not enabled yet. Enable the Google provider under Supabase > Authentication > Providers."
          : raw || "Failed to sign in with Google."
      );
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-off flex flex-col items-center justify-center py-6 sm:py-10 px-3 sm:px-4 font-sans select-none">
      <div className="max-w-md w-full card p-5 sm:p-8 shadow-[4px_4px_0px_#111827] sm:shadow-[6px_6px_0px_#111827] bg-white">
        <div className="text-center mb-6">
          <div className="w-14 h-14 bg-ink border-2 border-ink rounded-xl overflow-hidden mx-auto mb-3 p-2 flex items-center justify-center shadow-[2px_2px_0px_#111827]">
            <img src="/logo-black.png" alt="Example Agency Logo" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight uppercase text-ink leading-tight">Example Agency</h1>
          <span className="badge bg-brand text-ink border-1.5 border-ink text-[11px] font-bold uppercase tracking-wider mt-2 inline-block">
            Budget Tracker
          </span>
        </div>

        {error && (
          <div className="p-3 mb-4 rounded-lg bg-[#fef2f2] border-1.5 border-[#dc2626] text-[#dc2626] text-xs font-semibold flex items-start gap-2 shadow-[1px_1px_0px_#dc2626]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-snug">{error}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={isLoading}
          className="w-full bg-white hover:bg-off text-ink font-bold py-2.5 sm:py-3 px-4 rounded-lg border-2 border-ink shadow-[3px_3px_0px_#111827] hover:shadow-[1px_1px_0px_#111827] hover:translate-x-[1.5px] hover:translate-y-[1.5px] active:translate-x-[3px] active:translate-y-[3px] transition-all flex items-center justify-center gap-3 text-xs uppercase tracking-wider cursor-pointer disabled:opacity-60"
        >
          <img className="h-4 w-4" src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google" />
          <span>{isLoading ? "Redirecting…" : "Sign in with Google"}</span>
        </button>
      </div>
    </div>
  );
};

export default LoginView;
