'use client';

/**
 * Pop-up kunjungan pertama (DD-02, pemilik 2026-12-25: "ketika masuk ke pop up mukadimah langsung
 * disuruh untuk register"). Isinya formulir daftar itu sendiri, bukan perkenalan lima langkah yang
 * baru sampai ke daftar di akhir. Setelah akunnya jadi, izin lokasi ditanyakan sekali.
 *
 * Yang tidak berubah dari onboarding lama:
 *
 *   - **State dari server, bukan `localStorage`** (OQ-19). LS hanya kenyamanan render pertama;
 *     `GET /onboarding/state` yang memutuskan, dan keduanya direkonsiliasi saat dimuat.
 *   - **Consent lokasi menjadi baris database** lewat `POST /consents`, pada saat pengguna
 *     benar-benar memutuskan. Butir penjelasnya janji kebijakan, bukan redaksi (PRIVACY.md §4).
 *   - Tamu tetap boleh masuk tanpa akun: SPEC memberi tamu konsultasi dan rekomendasi.
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AuthFields, type AuthMode } from '../auth/auth-form';
import { authCopy } from '../auth/auth-copy';
import { AuthShell } from '../auth/auth-shell';
import { afterAuthHref } from '../auth/resume-link';
import { hasSessionHint } from '../auth/session';
import { useBootStep } from '../boot/boot';
import { useLocale } from '../locale';
import {
  completeOnboarding,
  fetchOnboardingState,
  LOCATION_LS_KEY,
  ONBOARDING_LS_KEY,
  recordLocationConsent,
  type OnboardingOutcome,
} from './onboarding-api';
import { forgetDevicePoint, refreshDevicePoint, rememberDevicePoint } from './device-place';
import { onboardingCopy } from './onboarding-copy';
import styles from './onboarding.module.css';

/** Teks UI mengikuti bahasa yang dipilih (Fase 15). */
function useOnboardingCopy() {
  return onboardingCopy(useLocale().locale);
}

type LocationState = 'ask' | 'pending' | 'granted' | 'denied' | 'blocked';
type Panel = AuthMode | 'location';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled)';

export function Onboarding() {
  const COPY = useOnboardingCopy();
  const AUTH = authCopy(useLocale().locale);
  const bootReady = useBootStep();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>('register');
  const [location, setLocation] = useState<LocationState>('ask');
  const sheetRef = useRef<HTMLDivElement>(null);

  // Kunjungan berikutnya: titik perangkat dibaca ulang tanpa dialog, bila izinnya masih ada.
  useEffect(() => {
    void refreshDevicePoint();
  }, []);

  // Rekonsiliasi LS ↔ server: LS mencegah kedipan, server yang memutuskan.
  useEffect(() => {
    let cancelled = false;
    const cached = safeLsGet();

    fetchOnboardingState()
      .then((state) => {
        if (cancelled) return;
        if (state === 'pending') {
          // Browser ini sudah pernah melihat onboarding, tetapi subjeknya baru di server (cookie tamu
          // berganti, masuk di akun lain): jangan tampilkan lagi — server disusulkan keadaannya
          // (pemilik 2026-10-19: "kalo user udh pernah buka website, wizardnya jangan tampilin lagi").
          // Yang pernah masuk di browser ini jelas tidak perlu diajak daftar.
          const known = seenOutcome(cached) ?? (hasSessionHint() ? 'done' : null);
          if (known !== null) {
            void completeOnboarding(known);
            // Keputusan lokasi ikut disusulkan, supaya ia tidak ditanya lagi di subjek yang baru
            // (P27-05, pemilik 2026-10-23: "lokasinya nempel"). Lihat `safeLocationGet`.
            const location = safeLocationGet();
            if (location !== null) void recordLocationConsent(location);
            return;
          }
          showFirstTime();
        } else {
          safeLsSet(state);
        }
      })
      .catch(() => {
        // API tidak terjangkau: hormati LS; tanpa LS, tampilkan — pengunjung baru
        // lebih mungkin benar-benar baru daripada kehilangan onboarding selamanya.
        if (!cancelled && cached === null && !hasSessionHint()) showFirstTime();
      })
      // Layar muat pertama menunggu langkah ini, berhasil atau tidak (P27-05).
      .finally(() => bootReady('onboarding'));

    // Ditandai "sudah dilihat" begitu tampil: menutup tab di tengah wizard tidak membuatnya muncul
    // lagi di kunjungan berikutnya. Menyelesaikannya mengganti tanda ini dengan hasil sebenarnya.
    function showFirstTime() {
      safeLsSet('skip');
      setOpen(true);
    }

    return () => {
      cancelled = true;
    };
  }, [bootReady]);

  const finish = useCallback((outcome: OnboardingOutcome) => {
    safeLsSet(outcome);
    setOpen(false);
    void completeOnboarding(outcome);
  }, []);

  /** Sesi baru hidup di memori tab; halaman dimuat ulang supaya riwayat dan namanya ikut tampil. */
  const enter = useCallback((resumedConversationId: string | null) => {
    window.location.href = afterAuthHref(window.location.search, resumedConversationId);
  }, []);

  const signedIn = useCallback(
    (resumedConversationId: string | null) => {
      safeLsSet('done');
      void completeOnboarding('done');
      // Yang masuk ke akun lama, atau sudah pernah memutuskan lokasi di browser ini, tidak ditanya lagi.
      if (panel === 'login' || safeLocationGet() !== null) enter(resumedConversationId);
      else setPanel('location');
    },
    [enter, panel],
  );

  const resolveLocation = useCallback((state: Exclude<LocationState, 'ask' | 'pending'>) => {
    setLocation(state);
    const granted = state === 'granted';
    safeLocationSet(granted);
    if (!granted) forgetDevicePoint();
    void recordLocationConsent(granted);
  }, []);

  const askLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      resolveLocation('blocked');
      return;
    }
    setLocation('pending');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        rememberDevicePoint(position.coords.latitude, position.coords.longitude);
        resolveLocation('granted');
      },
      (error) => resolveLocation(error.code === error.PERMISSION_DENIED ? 'blocked' : 'denied'),
      { timeout: 6_000, maximumAge: 600_000 },
    );
  }, [resolveLocation]);

  // Fokus masuk ke dialog, bukan ke kolom pertama: di ponsel itu langsung membuka papan ketik.
  useEffect(() => {
    if (open) sheetRef.current?.focus();
  }, [open, panel]);

  if (!open) return null;

  const dismiss = () => (panel === 'location' ? enter(null) : finish('guest'));

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.key !== 'Tab') return;
    // Fokus berputar di dalam dialog.
    const items = [...(sheetRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const first = items[0];
    const last = items.at(-1);
    const current = document.activeElement;
    if (event.shiftKey && (current === first || current === sheetRef.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  const heading =
    panel === 'location' ? COPY.location : panel === 'login' ? AUTH.login : COPY.register;
  const resolved = location !== 'ask' && location !== 'pending';

  return (
    <div className={styles.scrim}>
      <div
        ref={sheetRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={heading.title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className={styles.scroll}>
          <AuthShell
            mode={panel}
            title={heading.title}
            subtitle={heading.subtitle}
            mood={panel === 'location' ? 'thanks' : 'happy'}
          >
            {panel === 'location' ? (
              <div className={styles.locationPanel}>
                <LocationNote location={location} />
                <button
                  type="button"
                  className={styles.primary}
                  disabled={location === 'pending'}
                  onClick={resolved ? () => enter(null) : askLocation}
                >
                  {resolved
                    ? COPY.actions.start
                    : location === 'pending'
                      ? COPY.actions.requesting
                      : COPY.actions.enableLocation}
                </button>
                {!resolved && (
                  <button
                    type="button"
                    className={styles.quiet}
                    onClick={() => {
                      resolveLocation('denied');
                      enter(null);
                    }}
                  >
                    {COPY.actions.later}
                  </button>
                )}
              </div>
            ) : (
              <AuthFields
                key={panel}
                mode={panel}
                onDone={signedIn}
                onSwitch={setPanel}
                footer={
                  <button type="button" className={styles.quiet} onClick={() => finish('guest')}>
                    {COPY.actions.continueAsGuest}
                  </button>
                }
              />
            )}
          </AuthShell>
        </div>
        <button
          type="button"
          className={styles.close}
          aria-label={COPY.actions.close}
          onClick={dismiss}
        >
          ×
        </button>
      </div>
    </div>
  );
}

function LocationNote({ location }: { location: LocationState }) {
  const COPY = useOnboardingCopy();
  if (location === 'granted') {
    return (
      <div className={styles.grantedCard} role="status">
        <div className={styles.grantedHead}>
          <span className={styles.grantedCheck}>✓</span>
          {COPY.locationNote.granted.title}
        </div>
        <div className={styles.grantedBody}>{COPY.locationNote.granted.body}</div>
      </div>
    );
  }
  if (location === 'denied') {
    return (
      <div className={styles.deniedCard} role="status">
        <div className={styles.deniedTitle}>{COPY.locationNote.denied.title}</div>
        <div className={styles.deniedBody}>{COPY.locationNote.denied.body}</div>
      </div>
    );
  }
  if (location === 'blocked') {
    return (
      <div className={styles.blockedCard} role="status">
        <div className={styles.blockedTitle}>{COPY.locationNote.blocked.title}</div>
        <div className={styles.blockedBody}>{COPY.locationNote.blocked.body}</div>
      </div>
    );
  }
  return (
    <div className={styles.knowCard}>
      <div className={styles.knowTitle}>{COPY.locationNote.knowTitle}</div>
      {COPY.locationNote.points.map((point) => (
        <div key={point} className={styles.knowPoint}>
          <span>·</span>
          {point}
        </div>
      ))}
    </div>
  );
}

function safeLsGet(): string | null {
  try {
    return localStorage.getItem(ONBOARDING_LS_KEY);
  } catch {
    return null;
  }
}

function safeLsSet(value: string): void {
  try {
    localStorage.setItem(ONBOARDING_LS_KEY, value);
  } catch {
    // Mode privat yang menolak LS hanya kehilangan kenyamanan render pertama.
  }
}

/** Hasil onboarding yang tersimpan di browser ini, atau `null` bila belum pernah tampil. */
function seenOutcome(cached: string | null): OnboardingOutcome | null {
  return cached === 'done' || cached === 'guest' || cached === 'skip' ? cached : null;
}

/**
 * Keputusan lokasi di browser ini — kenyamanan yang sama dengan `ONBOARDING_LS_KEY`, bukan sumber
 * kebenaran: yang berwenang tetap baris consent di server. Ia hanya dipakai untuk menyusulkan
 * keputusan yang sudah pernah diambil ke subjek server yang baru (cookie tamu berganti), supaya
 * orangnya tidak ditanya lagi. Nilainya boolean, bukan koordinat: lokasi sendiri tidak disimpan.
 */
function safeLocationGet(): boolean | null {
  try {
    const value = localStorage.getItem(LOCATION_LS_KEY);
    return value === 'granted' ? true : value === 'denied' ? false : null;
  } catch {
    return null;
  }
}

function safeLocationSet(granted: boolean): void {
  try {
    localStorage.setItem(LOCATION_LS_KEY, granted ? 'granted' : 'denied');
  } catch {
    // Mode privat yang menolak LS hanya kehilangan kenyamanan ini.
  }
}
