
import React, { useState } from 'react';
import {
  Lock,
  Mail,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

import { AuthUser, UserSettings } from '../types';

import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signInWithPopup,
  signOut,
  sendEmailVerification,
  reload,
  linkWithCredential,
  GoogleAuthProvider,
} from 'firebase/auth';

import type { AuthCredential } from 'firebase/auth';

import { auth, googleProvider } from '../lib/firebase';

interface AuthPageProps {
  onLoginSuccess: (
    user: AuthUser,
    initialSettings?: Partial<UserSettings>
  ) => void;
  settings: UserSettings;
  onCancel?: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  onLoginSuccess,
  settings,
  onCancel,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');

  // Form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Status and feedback states
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Email verification state
  const [pendingVerificationEmail, setPendingVerificationEmail] =
    useState<string | null>(null);

  // Pending Google credential for an existing Email/Password account.
  const [pendingGoogleCredential, setPendingGoogleCredential] =
    useState<AuthCredential | null>(null);

  const [pendingGoogleEmail, setPendingGoogleEmail] =
    useState<string | null>(null);

  const isDark = settings.darkMode;

  // Accept only Gmail addresses.
  const isGmailAddress = (value: string): boolean => {
    return /^[^@\s]+@gmail\.com$/i.test(value.trim());
  };

  // Convert Firebase user into the application's user model.
  const createAppUser = (
    fbUser: typeof auth.currentUser
  ): AuthUser | null => {
    if (!fbUser || !fbUser.email) {
      return null;
    }

    const displayName =
      fbUser.displayName ||
      fbUser.email.split('@')[0].replace(/[._-]/g, ' ') ||
      'User';

    return {
      id: fbUser.uid,
      name: displayName,
      email: fbUser.email,
      currency: settings.currency || 'USD',
      createdAt:
        fbUser.metadata.creationTime || new Date().toISOString(),
    };
  };

  // Google Sign In
  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      const userCredential = await signInWithPopup(
        auth,
        googleProvider
      );

      const fbUser = userCredential.user;
      const googleEmail = fbUser.email?.trim().toLowerCase();

      if (!googleEmail || !isGmailAddress(googleEmail)) {
        await signOut(auth);

        setErrorMessage(
          'Only Google accounts with a @gmail.com email address are allowed.'
        );
        return;
      }

      if (!fbUser.emailVerified) {
        await signOut(auth);

        setErrorMessage(
          'Your Google email address could not be verified. Please try again with a verified Gmail account.'
        );
        return;
      }

      const user = createAppUser(fbUser);

      if (!user) {
        await signOut(auth);

        setErrorMessage(
          'Unable to retrieve your Google account information. Please try again.'
        );
        return;
      }

      // Normal Google sign-in succeeded.
      setPendingGoogleCredential(null);
      setPendingGoogleEmail(null);
      setPendingVerificationEmail(null);

      onLoginSuccess(user);
    } catch (err: unknown) {
      const errObj = err as {
        code?: string;
        message?: string;
        customData?: {
          email?: string;
        };
      };

      let msg = 'Google sign-in failed. Please try again.';

      switch (errObj?.code) {
        case 'auth/popup-closed-by-user':
          msg = 'Google sign-in was cancelled.';
          break;

        case 'auth/popup-blocked':
          msg =
            'Your browser blocked the Google sign-in popup. Please allow popups and try again.';
          break;

        case 'auth/cancelled-popup-request':
          msg =
            'Another Google sign-in request is already in progress.';
          break;

        case 'auth/account-exists-with-different-credential': {
          // Recover the Google credential that Firebase could not use
          // because an account with this email already exists.
          const googleCredential =
            GoogleAuthProvider.credentialFromError(err as never);

          const existingEmail =
            errObj.customData?.email?.trim().toLowerCase();

          if (
            googleCredential &&
            existingEmail &&
            isGmailAddress(existingEmail)
          ) {
            setPendingGoogleCredential(googleCredential);
            setPendingGoogleEmail(existingEmail);
            setEmail(existingEmail);
            setPassword('');

            setSuccessMessage(
              `An account already exists for ${existingEmail}. Sign in below using your existing password. We will then link your Google account without changing your existing account or data.`
            );

            setErrorMessage(null);
            return;
          }

          msg =
            'An account already exists with this email, but the Google credential could not be recovered. Sign in using your existing method.';
          break;
        }

        case 'auth/unauthorized-domain':
          msg =
            'This domain is not authorized for Firebase Authentication. Check Firebase Authorized Domains.';
          break;

        case 'auth/operation-not-allowed':
          msg =
            'Google sign-in is not enabled in Firebase Authentication.';
          break;

        default:
          if (errObj?.message) {
            msg = errObj.message;
          }
      }

      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  // Resend Firebase email verification link.
  const handleResendVerification = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = (
      pendingVerificationEmail || email
    ).trim().toLowerCase();

    if (!cleanEmail || !isGmailAddress(cleanEmail)) {
      setErrorMessage('Please enter a valid Gmail address.');
      return;
    }

    if (!password || password.length < 6) {
      setErrorMessage(
        'Enter your account password to resend the verification email.'
      );
      return;
    }

    setLoading(true);

    try {
      const userCredential = await signInWithEmailAndPassword(
        auth,
        cleanEmail,
        password
      );

      const fbUser = userCredential.user;

      await reload(fbUser);

      if (fbUser.emailVerified) {
        await signOut(auth);

        setPendingVerificationEmail(null);
        setSuccessMessage(
          'Your email is already verified. You can now sign in.'
        );
        setPassword('');
        return;
      }

      await sendEmailVerification(fbUser);
      await signOut(auth);

      setPendingVerificationEmail(cleanEmail);
      setSuccessMessage(
        `A new verification link has been sent to ${cleanEmail}. Please check your inbox and spam folder.`
      );
    } catch (err: unknown) {
      const errObj = err as { code?: string; message?: string };

      let msg = 'Unable to resend the verification email. Please try again.';

      switch (errObj?.code) {
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
          msg = 'Invalid email or password. Please check your credentials.';
          break;

        case 'auth/too-many-requests':
          msg =
            'Too many attempts. Please wait a while before trying again.';
          break;

        case 'auth/network-request-failed':
          msg =
            'Network error. Check your internet connection and try again.';
          break;

        default:
          if (errObj?.message) {
            msg = errObj.message;
          }
      }

      if (auth.currentUser) {
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.error(
            'Failed to sign out after verification resend error:',
            signOutError
          );
        }
      }

      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  // Email and Password Sign In / Sign Up
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    if (!isGmailAddress(cleanEmail)) {
      setErrorMessage(
        'Only Gmail addresses ending in @gmail.com are allowed.'
      );
      return;
    }

    if (!password || password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup' && !name.trim()) {
      setErrorMessage('Please enter your full name.');
      return;
    }

    // The password sign-in must match the email that produced
    // the pending Google credential.
    if (
      mode === 'signin' &&
      pendingGoogleCredential &&
      pendingGoogleEmail &&
      cleanEmail !== pendingGoogleEmail
    ) {
      setErrorMessage(
        `Please sign in using the existing account ${pendingGoogleEmail} to link Google.`
      );
      return;
    }

    setLoading(true);

    try {
      if (mode === 'signin') {
        const userCredential = await signInWithEmailAndPassword(
          auth,
          cleanEmail,
          password
        );

        let fbUser = userCredential.user;

        await reload(fbUser);

        if (!fbUser.emailVerified) {
          setPendingVerificationEmail(cleanEmail);

          await signOut(auth);

          setPassword('');

          setSuccessMessage(
            'Your email address is not verified yet. Enter your password and resend the verification link below.'
          );

          return;
        }

        if (!fbUser.email || !isGmailAddress(fbUser.email)) {
          await signOut(auth);

          setErrorMessage(
            'Only Gmail addresses ending in @gmail.com are allowed.'
          );
          return;
        }

        // Link the pending Google credential to the existing
        // Email/Password account.
        if (pendingGoogleCredential) {
          if (
            !pendingGoogleEmail ||
            fbUser.email.toLowerCase() !== pendingGoogleEmail
          ) {
            await signOut(auth);

            setErrorMessage(
              'The signed-in account does not match the Google account being linked.'
            );
            return;
          }

          try {
            const linkedCredential = await linkWithCredential(
              fbUser,
              pendingGoogleCredential
            );

            fbUser = linkedCredential.user;

            await reload(fbUser);

            console.info(
              '[Auth] Google provider linked to existing Firebase UID:',
              fbUser.uid
            );

            setPendingGoogleCredential(null);
            setPendingGoogleEmail(null);
          } catch (linkError: unknown) {
            const linkErr = linkError as {
              code?: string;
              message?: string;
            };

            let linkMessage =
              'Unable to link your Google account. Please try again.';

            switch (linkErr.code) {
              case 'auth/credential-already-in-use':
                linkMessage =
                  'This Google account is already linked to another Firebase account. No account data was changed.';
                break;

              case 'auth/provider-already-linked':
                // The provider is already linked to this account.
                // Continue with the existing authenticated account.
                console.info(
                  '[Auth] Google provider is already linked to this account.'
                );
                setPendingGoogleCredential(null);
                setPendingGoogleEmail(null);
                break;

              case 'auth/email-already-in-use':
                linkMessage =
                  'This Google email is already associated with another account. No account data was changed.';
                break;

              case 'auth/requires-recent-login':
                linkMessage =
                  'Your session needs to be refreshed. Please sign in again and retry Google linking.';
                break;

              default:
                if (linkErr.message) {
                  linkMessage = linkErr.message;
                }
            }

            // Only continue for the already-linked case.
            if (linkErr.code !== 'auth/provider-already-linked') {
              await signOut(auth);
              setErrorMessage(linkMessage);
              return;
            }
          }
        }

        const user = createAppUser(fbUser);

        if (!user) {
          await signOut(auth);

          setErrorMessage(
            'Unable to retrieve your account information. Please try again.'
          );
          return;
        }

        setPendingVerificationEmail(null);
        onLoginSuccess(user);
      } else {
        const userCredential = await createUserWithEmailAndPassword(
          auth,
          cleanEmail,
          password
        );

        const fbUser = userCredential.user;

        if (name.trim()) {
          try {
            await updateProfile(fbUser, {
              displayName: name.trim(),
            });
          } catch (profileError) {
            console.warn('Profile update warning:', profileError);
          }
        }

        await sendEmailVerification(fbUser);
        await signOut(auth);

        setPendingVerificationEmail(cleanEmail);
        setPassword('');
        setMode('signin');

        setSuccessMessage(
          `Account created successfully. A verification link has been sent to ${cleanEmail}. Verify your email before signing in.`
        );
      }
    } catch (err: unknown) {
      const errObj = err as {
        code?: string;
        message?: string;
      };

      let msg =
        'Authentication failed. Please verify your credentials.';

      switch (errObj?.code) {
        case 'auth/email-already-in-use':
          msg =
            'An account with this Gmail address already exists. Please sign in instead.';
          break;

        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
          msg =
            'Invalid email or password. Please check your credentials.';
          break;

        case 'auth/weak-password':
          msg =
            'Your password is too weak. Please use at least 6 characters.';
          break;

        case 'auth/too-many-requests':
          msg =
            'Too many attempts. Please wait a while and try again.';
          break;

        case 'auth/network-request-failed':
          msg =
            'Network error. Check your internet connection and try again.';
          break;

        default:
          if (errObj?.message) {
            msg = errObj.message;
          }
      }

      if (auth.currentUser && mode === 'signup') {
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.error(
            'Failed to sign out after registration error:',
            signOutError
          );
        }
      }

      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      id="northlight-auth-page"
      className={`min-h-screen flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8 transition-colors ${
        isDark
          ? 'bg-[#0c0e14] text-slate-100'
          : 'bg-[#f4f6fb] text-slate-900'
      }`}
    >
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-3xl bg-[#1e202a] dark:bg-white text-white dark:text-slate-950 font-bold text-2xl shadow-lg mb-2">
            N
          </div>

          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {mode === 'signin'
              ? 'Welcome to Northlight'
              : 'Create your Northlight account'}
          </h2>

          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {mode === 'signin'
              ? 'Sign in to access your ledger, recurring payments & analytics'
              : 'Sign up to start tracking your daily expenses & recurrent bills'}
          </p>
        </div>

        <div
          className={`rounded-3xl border p-6 sm:p-8 shadow-xl transition-all ${
            isDark
              ? 'bg-[#151821] border-slate-800 shadow-slate-950/50'
              : 'bg-white border-slate-200/80 shadow-slate-200/60'
          }`}
        >
          <div
            className={`p-1 rounded-2xl border flex items-center mb-6 transition-colors ${
              isDark
                ? 'bg-[#1c202d] border-slate-700/80'
                : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              id="auth-tab-signin"
              type="button"
              onClick={() => {
                setMode('signin');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                mode === 'signin'
                  ? isDark
                    ? 'bg-[#2b3145] text-white shadow-xs'
                    : 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign In
            </button>

            <button
              id="auth-tab-signup"
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                mode === 'signup'
                  ? isDark
                    ? 'bg-[#2b3145] text-white shadow-xs'
                    : 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          {successMessage && (
            <div
              id="auth-success-banner"
              className="mb-5 p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-medium flex items-start gap-2.5 animate-in fade-in"
            >
              <CheckCircle2
                size={18}
                className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
              />

              <div className="flex-1">
                <p className="font-bold text-emerald-900 dark:text-emerald-200">
                  {pendingVerificationEmail
                    ? 'Email Verification Required'
                    : pendingGoogleCredential
                      ? 'Existing Account Detected'
                      : 'Success'}
                </p>

                <p className="mt-0.5 leading-relaxed">
                  {successMessage}
                </p>

                {pendingVerificationEmail && (
                  <button
                    id="auth-resend-verification-btn"
                    type="button"
                    onClick={handleResendVerification}
                    disabled={loading || !password}
                    className="mt-3 font-bold underline underline-offset-2 hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loading
                      ? 'Sending...'
                      : 'Resend verification email'}
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            id="auth-google-btn"
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className={`w-full py-3 rounded-2xl border text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 ${
              isDark
                ? 'bg-[#1c202d] border-slate-700 hover:bg-[#252b3b] text-slate-100'
                : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-800'
            }`}
          >
            {loading ? (
              <div className="w-5 h-5 border-2 border-slate-300 border-t-indigo-600 rounded-full animate-spin" />
            ) : (
              <>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="w-5 h-5"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 3.08 13.22l7.98 6.19C12.96 13.72 18.02 9.5 24 9.5Z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6C44.4 37.99 46.98 31.89 46.98 24.55Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M11.06 28.59A14.4 14.4 0 0 1 10.3 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 3.08 10.78l7.98-6.19Z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.94-2.13 15.89-5.8l-7.73-6c-2.15 1.45-4.9 2.3-8.16 2.3-5.98 0-11.04-4.22-12.94-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"
                  />
                </svg>

                <span>Continue with Google</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-3 my-5">
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Or continue with email
            </span>
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-fullname-input"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5"
                >
                  Full Name
                </label>

                <div
                  className={`flex items-center px-3.5 py-2.5 rounded-2xl border transition-colors ${
                    isDark
                      ? 'bg-[#1c202d] border-slate-700/80 focus-within:border-indigo-500'
                      : 'bg-[#f8f9fc] border-slate-200 focus-within:border-indigo-600'
                  }`}
                >
                  <User
                    size={16}
                    className="text-slate-400 mr-2.5 shrink-0"
                  />

                  <input
                    id="auth-fullname-input"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Jordan Miller"
                    className="w-full text-xs sm:text-sm font-medium focus:outline-none bg-transparent"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email-input"
                className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5"
              >
                Gmail Address
              </label>

              <div
                className={`flex items-center px-3.5 py-2.5 rounded-2xl border transition-colors ${
                  isDark
                    ? 'bg-[#1c202d] border-slate-700/80 focus-within:border-indigo-500'
                    : 'bg-[#f8f9fc] border-slate-200 focus-within:border-indigo-600'
                }`}
              >
                <Mail
                  size={16}
                  className="text-slate-400 mr-2.5 shrink-0"
                />

                <input
                  id="auth-email-input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full text-xs sm:text-sm font-medium focus:outline-none bg-transparent"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password-input"
                className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5"
              >
                Password
              </label>

              <div
                className={`flex items-center px-3.5 py-2.5 rounded-2xl border transition-colors ${
                  isDark
                    ? 'bg-[#1c202d] border-slate-700/80 focus-within:border-indigo-500'
                    : 'bg-[#f8f9fc] border-slate-200 focus-within:border-indigo-600'
                }`}
              >
                <Lock
                  size={16}
                  className="text-slate-400 mr-2.5 shrink-0"
                />

                <input
                  id="auth-password-input"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full text-xs sm:text-sm font-medium focus:outline-none bg-transparent"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 ml-2 cursor-pointer"
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff size={16} />
                  ) : (
                    <Eye size={16} />
                  )}
                </button>
              </div>
            </div>

            {mode === 'signin' && (
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-600 dark:text-slate-400 font-medium">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Remember this device</span>
                </label>
              </div>
            )}

            <button
              id="auth-submit-btn"
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white text-xs sm:text-sm font-bold shadow-md shadow-indigo-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <span>
                    {mode === 'signin'
                      ? pendingGoogleCredential
                        ? 'Sign In & Link Google'
                        : 'Sign In'
                      : 'Create Account'}
                  </span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>

          {errorMessage && (
            <div
              id="auth-error-banner"
              className="mt-4 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-start gap-2.5 animate-in fade-in"
            >
              <AlertCircle
                size={17}
                className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
              />

              <div className="flex-1">
                <p className="font-bold text-rose-800 dark:text-rose-200">
                  Authentication Error
                </p>
                <p className="mt-0.5 leading-relaxed">
                  {errorMessage}
                </p>
              </div>
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-slate-200/80 dark:border-slate-800 text-center">
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Your expenses, recurrent payments, and budget limits are private to your authenticated account.
            </p>
          </div>

          {onCancel && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={onCancel}
                className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer font-medium"
              >
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
