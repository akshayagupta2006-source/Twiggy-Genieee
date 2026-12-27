import { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ApiError, commerceApi } from '../lib/api';
import { ALLERGEN_OPTIONS, CITIES, DIET_OPTIONS } from '../lib/cuisine-visuals';
import type { Allergen, AuthResponse, DietType, SafeUser } from '../types/commerce';

interface AuthModalProps {
  open: boolean;
  initialTab?: 'login' | 'register' | 'profile';
  token: string | null;
  currentUser: SafeUser | null;
  onClose: () => void;
  onAuthSuccess: (auth: AuthResponse) => void;
  onProfileUpdated: (user: SafeUser) => void;
}

export function AuthModal({
  open,
  initialTab = 'login',
  token,
  currentUser,
  onClose,
  onAuthSuccess,
  onProfileUpdated,
}: AuthModalProps) {
  const isProfileMode = Boolean(token && currentUser && initialTab === 'profile');
  const [mode, setMode] = useState<'login' | 'register'>(
    initialTab === 'register' ? 'register' : 'login',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState(currentUser?.name ?? '');
  const [city, setCity] = useState(currentUser?.profile?.city ?? 'Bengaluru');
  const [diet, setDiet] = useState<DietType>(currentUser?.profile?.diet ?? 'veg');
  const [allergens, setAllergens] = useState<Allergen[]>(currentUser?.profile?.allergens ?? []);
  const [defaultAddress, setDefaultAddress] = useState(
    currentUser?.profile?.defaultAddress ?? '12 MG Road, Bengaluru',
  );
  const [budget, setBudget] = useState<string>(
    currentUser?.profile?.budget != null ? String(currentUser.profile.budget) : '500',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (value: Allergen) => {
    setAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const parsedBudget = budget.trim() ? Number(budget.trim()) : null;
    if (parsedBudget !== null && (!Number.isInteger(parsedBudget) || parsedBudget <= 0)) {
      setError('Budget must be a positive whole rupee amount');
      setSubmitting(false);
      return;
    }

    try {
      if (isProfileMode && token) {
        const res = await commerceApi.updateProfile(token, {
          diet,
          allergens,
          city,
          defaultAddress: defaultAddress.trim() || null,
          budget: parsedBudget,
        });
        onProfileUpdated(res.user);
        onClose();
        return;
      }

      if (mode === 'login') {
        const res = await commerceApi.login({ email: email.trim(), password });
        onAuthSuccess(res);
        onClose();
        return;
      }

      const res = await commerceApi.register({
        email: email.trim(),
        password,
        name: name.trim(),
        city,
        diet,
        allergens,
        ...(defaultAddress.trim() ? { defaultAddress: defaultAddress.trim() } : {}),
        budget: parsedBudget,
      });
      onAuthSuccess(res);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to complete request. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1B18]/45 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-label={
            isProfileMode
              ? 'Dietary and Delivery Profile'
              : mode === 'login'
                ? 'Sign in to Twiggy Genie'
                : 'Create Twiggy Genie Account'
          }
        >
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E4DBCD] bg-[#FFFDF9] p-6 shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF0E9] px-3 py-1 text-xs font-semibold text-[#F9571F]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {isProfileMode ? 'Safety & Delivery Profile' : 'Authenticated Commerce'}
                </span>
                <h2 className="font-display mt-3 text-2xl font-semibold text-[#1E1B18]">
                  {isProfileMode
                    ? 'Tune your dietary guardrails'
                    : mode === 'login'
                      ? 'Welcome back to Twiggy Genie'
                      : 'Create your culinary profile'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-[#E4DBCD] p-2 text-[#5E574E] transition hover:bg-[#F3ECE1] hover:text-[#1E1B18]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!isProfileMode && (
              <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-[#F3ECE1] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`rounded-xl py-2 text-sm font-semibold transition ${
                    mode === 'login'
                      ? 'bg-[#FFFDF9] text-[#1E1B18] shadow-sm'
                      : 'text-[#5E574E] hover:text-[#1E1B18]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`rounded-xl py-2 text-sm font-semibold transition ${
                    mode === 'register'
                      ? 'bg-[#FFFDF9] text-[#1E1B18] shadow-sm'
                      : 'text-[#5E574E] hover:text-[#1E1B18]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {!isProfileMode && (
                <>
                  {mode === 'register' && (
                    <div>
                      <label
                        htmlFor="auth-name"
                        className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]"
                      >
                        Full Name
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="mt-1 w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]"
                    >
                      Email
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="aarav@example.com"
                      className="mt-1 w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]"
                    >
                      Password {mode === 'register' && '(min 8 chars)'}
                    </label>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="mt-1 w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
                    />
                  </div>
                </>
              )}

              {(isProfileMode || mode === 'register') && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="profile-city"
                        className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]"
                      >
                        City
                      </label>
                      <select
                        id="profile-city"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="profile-budget"
                        className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]"
                      >
                        Budget Limit (INR)
                      </label>
                      <input
                        id="profile-budget"
                        type="number"
                        min={1}
                        step={1}
                        value={budget}
                        onChange={(e) => setBudget(e.target.value)}
                        placeholder="No limit"
                        className="mt-1 w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]">
                      Dietary Preference
                    </span>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      {DIET_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setDiet(opt.value)}
                          className={`rounded-xl border px-3 py-2 text-left transition ${
                            diet === opt.value
                              ? 'border-[#F9571F] bg-[#FFF0E9] text-[#1E1B18]'
                              : 'border-[#E4DBCD] bg-[#FAF6F0] text-[#5E574E] hover:border-[#1E1B18]/30'
                          }`}
                        >
                          <div className="text-xs font-semibold">{opt.label}</div>
                          <div className="text-[11px] opacity-80">{opt.description}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]">
                      Allergen Exclusions
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {ALLERGEN_OPTIONS.map((a) => {
                        const active = allergens.includes(a.value);
                        return (
                          <button
                            key={a.value}
                            type="button"
                            onClick={() => toggleAllergen(a.value)}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              active
                                ? 'border-[#C83232] bg-[#FDECEC] text-[#C83232]'
                                : 'border-[#E4DBCD] bg-[#FAF6F0] text-[#5E574E] hover:border-[#1E1B18]/30'
                            }`}
                          >
                            {active ? `No ${a.label}` : a.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="profile-address"
                      className="block text-xs font-semibold uppercase tracking-wide text-[#5E574E]"
                    >
                      Default Delivery Address
                    </label>
                    <input
                      id="profile-address"
                      type="text"
                      value={defaultAddress}
                      onChange={(e) => setDefaultAddress(e.target.value)}
                      placeholder="12 MG Road, Bengaluru"
                      className="mt-1 w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
                    />
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#C83232]/30 bg-[#FDECEC] px-3.5 py-2.5 text-xs font-medium text-[#C83232]"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#F9571F] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#DC420E] disabled:opacity-60"
              >
                {submitting
                  ? 'Saving...'
                  : isProfileMode
                    ? 'Save Dietary & Delivery Profile'
                    : mode === 'login'
                      ? 'Sign In'
                      : 'Create Account & Continue'}
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
