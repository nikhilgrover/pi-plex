import { useState, type FormEvent } from 'react';
import { Lock, Loader2 } from 'lucide-react';
import { api } from '../api/client';

interface PasscodeGateProps {
  onAuthenticated: () => void;
}

export function PasscodeGate({ onAuthenticated }: PasscodeGateProps) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.login(passcode);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect passcode');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl border border-zinc-800 bg-zinc-900 p-7 shadow-2xl"
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-center text-xl font-bold text-zinc-100">pi-plex</h1>
        <p className="mt-1 text-center text-xs text-zinc-400">
          Enter your passcode to manage downloads & storage
        </p>

        <input
          type="password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          placeholder="Passcode"
          autoFocus
          required
          className="mt-5 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
        />

        {error && (
          <p className="mt-2.5 text-center text-xs text-red-400">{error}</p>
        )}

        <button
          type="submit"
          disabled={loading || !passcode}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Unlock
        </button>
      </form>
    </div>
  );
}
