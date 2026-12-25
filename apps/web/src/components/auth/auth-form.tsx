'use client';

/**
 * Formulir masuk dan daftar (DD-02, menutup OQ-21 untuk dua layar ini). Dipakai di dua tempat:
 * halaman `/register` dan `/login` (`AuthForm`), dan pop-up kunjungan pertama yang langsung
 * mengajak daftar (`AuthFields` di dalam `Onboarding`).
 *
 * Satu komponen untuk masuk dan daftar karena bedanya hanya beberapa kolom dan satu endpoint; dua
 * komponen yang 90% sama akan menyimpang.
 */

import { useCallback, useState, type ReactNode } from 'react';
import { authCopy } from './auth-copy';
import { AuthShell } from './auth-shell';
import { useLocale } from '../locale';
import { login, recordSalesContactConsent, register } from './auth-api';
import { afterAuthHref } from './resume-link';
import styles from './auth.module.css';

export type AuthMode = 'login' | 'register';

/** Batas bawah kata sandi di server; di sini hanya untuk petunjuk selama mengetik. */
const MIN_PASSWORD = 12;

/** Teks UI mengikuti bahasa yang dipilih (Fase 15). */
function useAuthCopy() {
  return authCopy(useLocale().locale);
}

type FieldName = 'email' | 'phone' | 'password';
interface FormError {
  readonly text: string;
  /** Kolom yang harus diperbaiki; tanpa ini galatnya tentang keseluruhan formulir. */
  readonly field?: FieldName;
}

/** Kode galat API → teks dan kolomnya, dari copy bahasa aktif. */
function errorFor(
  copy: ReturnType<typeof authCopy>,
  mode: AuthMode,
  result: { readonly code?: string; readonly reason?: string },
): FormError {
  if (result.reason === 'phone') return { text: copy.errors.phoneInvalid, field: 'phone' };
  switch (result.code) {
    case 'UNAUTHENTICATED':
      return { text: copy.errors.invalid };
    case 'VALIDATION_FAILED':
      return { text: copy.errors.weakPassword, field: 'password' };
    case 'EMAIL_ALREADY_REGISTERED':
      return mode === 'register'
        ? { text: copy.errors.emailTaken, field: 'email' }
        : { text: copy.errors.emailTaken };
    case 'RATE_LIMITED':
      return { text: copy.errors.rateLimited };
    default:
      return { text: copy.errors.generic };
  }
}

/**
 * Ikon mata, SVG inline — bukan emoji dan bukan pustaka ikon. `currentColor` membuatnya ikut warna
 * tombolnya, termasuk di mode gelap.
 */
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1.5 8s2.5-4 6.5-4 6.5 4 6.5 4-2.5 4-6.5 4S1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="1.9" />
      {crossed && <path d="M2.5 13.5 13.5 2.5" />}
    </svg>
  );
}

/** Satu kolom isian. Petunjuk dan galat di LUAR label supaya tidak ikut jadi nama aksesibelnya. */
function Field({
  id,
  label,
  hint,
  hintDone = false,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  hintDone?: boolean;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {error !== undefined ? (
        <p id={`${id}-error`} className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : (
        hint !== undefined && (
          <span id={`${id}-hint`} className={hintDone ? styles.hintDone : styles.hint}>
            {hint}
          </span>
        )
      )}
    </div>
  );
}

export function AuthFields({
  mode,
  onDone,
  onSwitch,
  note,
  footer,
}: {
  mode: AuthMode;
  /** Akun siap dan sesi aktif; `resumedConversationId` = percakapan tamu yang ikut pindah. */
  onDone: (resumedConversationId: string | null) => void;
  onSwitch: (mode: AuthMode) => void;
  note?: string;
  footer?: ReactNode;
}) {
  const COPY = useAuthCopy();
  const copy = mode === 'login' ? COPY.login : COPY.register;
  const registering = mode === 'register';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  /** Opt-in dihubungi tim Pralon (OQ-76): tidak pernah tercentang tanpa pilihan pengguna. */
  const [salesContact, setSalesContact] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<FormError | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const submit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setError(null);

      const result = registering
        ? await register(name, email, password, phone)
        : await login(email, password);

      if (result.ok) {
        // Pilihan opt-in dicatat sebagai consent ber-versi kebijakan. Gagal mencatat tidak menahan
        // pendaftaran: pilihannya tetap bisa diubah di menu Akun.
        if (registering) await recordSalesContactConsent(salesContact);
        onDone(result.resumedConversationId ?? null);
        return;
      }
      setError(errorFor(COPY, mode, result));
      setBusy(false);
    },
    [COPY, busy, email, mode, name, onDone, password, phone, registering, salesContact],
  );

  const fieldError = (field: FieldName) => (error?.field === field ? error.text : undefined);
  /** Kolom yang diperbaiki pengguna kehilangan tanda galatnya sejak ketikan pertama. */
  const edit = (field: FieldName, set: (value: string) => void) => (value: string) => {
    set(value);
    if (error?.field === field) setError(null);
  };
  const describedBy = (field: FieldName, hinted: boolean) =>
    fieldError(field) !== undefined ? `${field}-error` : hinted ? `${field}-hint` : undefined;

  const missing = MIN_PASSWORD - password.length;
  const passwordHint =
    password === ''
      ? COPY.fields.passwordHint
      : missing > 0
        ? COPY.fields.passwordMissing(missing)
        : COPY.fields.passwordEnough;

  return (
    <form className={styles.form} onSubmit={submit}>
      {registering && (
        <div className={styles.pair}>
          <Field id="name" label={COPY.fields.name}>
            <input
              id="name"
              className={styles.input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
            />
          </Field>
          <Field
            id="phone"
            label={COPY.fields.phone}
            hint={COPY.fields.phoneHint}
            error={fieldError('phone')}
          >
            <input
              id="phone"
              className={styles.input}
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => edit('phone', setPhone)(e.target.value)}
              autoComplete="tel"
              placeholder={COPY.fields.phonePlaceholder}
              aria-describedby={describedBy('phone', true)}
              aria-invalid={fieldError('phone') !== undefined}
              required
            />
          </Field>
        </div>
      )}

      <Field id="email" label={COPY.fields.email} error={fieldError('email')}>
        <input
          id="email"
          className={styles.input}
          type="email"
          value={email}
          onChange={(e) => edit('email', setEmail)(e.target.value)}
          autoComplete="email"
          aria-describedby={describedBy('email', false)}
          aria-invalid={fieldError('email') !== undefined}
          required
        />
      </Field>

      <Field
        id="password"
        label={COPY.fields.password}
        {...(registering ? { hint: passwordHint, hintDone: password !== '' && missing <= 0 } : {})}
        error={fieldError('password')}
      >
        <span className={styles.passwordWrap}>
          <input
            id="password"
            className={[styles.input, styles.passwordInput].join(' ')}
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => edit('password', setPassword)(e.target.value)}
            autoComplete={registering ? 'new-password' : 'current-password'}
            minLength={MIN_PASSWORD}
            aria-describedby={describedBy('password', registering)}
            aria-invalid={fieldError('password') !== undefined}
            required
          />
          {/* `type="button"`: tanpa itu ia men-submit formulir, dan pengguna yang hanya ingin
              memeriksa ketikannya justru mengirim kredensial. */}
          <button
            type="button"
            className={styles.passwordToggle}
            onClick={() => setShowPassword((shown) => !shown)}
            aria-pressed={showPassword}
            aria-label={showPassword ? COPY.fields.hidePassword : COPY.fields.showPassword}
            title={showPassword ? COPY.fields.hidePassword : COPY.fields.showPassword}
          >
            <EyeIcon crossed={showPassword} />
          </button>
        </span>
      </Field>

      {registering && (
        <div className={styles.checkBlock}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={salesContact}
              onChange={(e) => setSalesContact(e.target.checked)}
              aria-describedby="sales-contact-hint"
            />
            <span>{COPY.fields.salesContact}</span>
          </label>
          <span id="sales-contact-hint" className={styles.hint}>
            {COPY.fields.salesContactHint}
          </span>
        </div>
      )}

      {note !== undefined && <p className={styles.resumeNote}>{note}</p>}

      {error !== null && error.field === undefined && (
        <p className={styles.error} role="alert">
          {error.text}
        </p>
      )}

      <button type="submit" className={styles.submit} disabled={busy} aria-busy={busy}>
        {busy && <span className={styles.spinner} aria-hidden="true" />}
        {busy ? copy.busy : copy.submit}
      </button>

      <a
        className={styles.switch}
        href={registering ? '/login' : '/register'}
        onClick={(event) => {
          event.preventDefault();
          onSwitch(registering ? 'login' : 'register');
        }}
      >
        {registering ? COPY.register.toLogin : COPY.login.toRegister}
      </a>
      {footer}
    </form>
  );
}

/** Halaman penuh `/register` dan `/login`. */
export function AuthForm({ mode }: { mode: AuthMode }) {
  const COPY = useAuthCopy();
  const copy = mode === 'login' ? COPY.login : COPY.register;
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <AuthShell mode={mode} title={copy.title} subtitle={copy.subtitle}>
          <AuthFields
            mode={mode}
            {...(mode === 'register' ? { note: COPY.register.resumeNote } : {})}
            // Percakapan tamu yang berpindah dibuka langsung — itu janji "tidak perlu mengulang
            // cerita" (invarian G-1). Datang dari register-gate (P8-09): aksinya ikut diteruskan.
            onDone={(resumed) => {
              window.location.href = afterAuthHref(window.location.search, resumed);
            }}
            // Pindah daftar ↔ masuk tidak boleh menjatuhkan percakapan yang sedang dilanjutkan.
            onSwitch={(next) => {
              window.location.href = `/${next}${window.location.search}`;
            }}
            footer={
              <a className={styles.quiet} href="/consultation">
                {COPY.backToChat}
              </a>
            }
          />
        </AuthShell>
      </div>
    </main>
  );
}
