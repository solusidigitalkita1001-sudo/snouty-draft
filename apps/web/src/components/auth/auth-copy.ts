/** Teks layar masuk dan daftar (DD-02), dipakai juga oleh pop-up kunjungan pertama. */

import type { Locale } from '@snouty/shared-types';
import { pickCopy, type CopyShape } from '../copy';

export const AUTH_COPY = {
  /** Gelembung maskot di panel kiri. */
  bubble: {
    register: 'Halo! Kenalan dulu, yuk.',
    login: 'Senang ketemu lagi!',
    location: 'Sebentar lagi selesai.',
  },
  backToChat: 'Kembali ke percakapan',

  login: {
    title: 'Masuk',
    subtitle: 'Lanjutkan konsultasi yang sudah Anda simpan.',
    submit: 'Masuk',
    busy: 'Sedang masuk…',
    toRegister: 'Belum punya akun? Daftar',
  },
  register: {
    title: 'Buat akun Anda',
    subtitle: 'Konsultasi dan hasil hitungannya tersimpan, bisa dibuka lagi kapan saja.',
    submit: 'Buat akun',
    busy: 'Membuat akun…',
    toLogin: 'Sudah punya akun? Masuk',
    /** Dari janji onboarding — tamu yang mendaftar tidak kehilangan percakapannya (G-1). */
    resumeNote:
      'Percakapan yang sedang berjalan akan ikut berpindah ke akun Anda, jadi Anda tidak perlu mengulang cerita.',
  },

  fields: {
    name: 'Nama',
    email: 'Email',
    password: 'Kata sandi',
    passwordHint: 'Minimal 12 karakter.',
    passwordMissing: (n: number) => `Kurang ${n} karakter lagi.`,
    passwordEnough: '✓ Panjangnya sudah cukup.',
    phone: 'Nomor HP (WhatsApp)',
    phonePlaceholder: '0812 3456 7890',
    phoneHint: 'Supaya tim Pralon bisa menghubungi Anda soal kebutuhan pipanya.',
    salesContact: 'Saya bersedia dihubungi tim Pralon soal kebutuhan pipa saya.',
    salesContactHint: 'Bisa diubah kapan saja di menu Akun.',
    showPassword: 'Tampilkan kata sandi',
    hidePassword: 'Sembunyikan kata sandi',
  },

  errors: {
    invalid: 'Email atau kata sandi tidak cocok.',
    emailTaken: 'Email ini sudah terdaftar. Coba masuk dengan email itu.',
    weakPassword: 'Kata sandi minimal 12 karakter.',
    phoneInvalid: 'Nomor HP belum sesuai. Pakai nomor seluler Indonesia, misalnya 0812 3456 7890.',
    rateLimited: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.',
    generic: 'Tidak bisa melanjutkan sekarang. Coba lagi sebentar.',
  },
} as const;

export const AUTH_COPY_EN: CopyShape<typeof AUTH_COPY> = {
  bubble: {
    register: "Hi! Let's get acquainted.",
    login: 'Good to see you again!',
    location: 'Almost there.',
  },
  backToChat: 'Back to the conversation',

  login: {
    title: 'Sign in',
    subtitle: 'Pick up the consultations you saved.',
    submit: 'Sign in',
    busy: 'Signing in…',
    toRegister: "Don't have an account? Sign up",
  },
  register: {
    title: 'Create your account',
    subtitle: 'Your consultations and calculations are saved, ready to reopen any time.',
    submit: 'Create account',
    busy: 'Creating account…',
    toLogin: 'Already have an account? Sign in',
    resumeNote:
      'Your current conversation will move to your account, so you will not have to start over.',
  },

  fields: {
    name: 'Name',
    email: 'Email',
    password: 'Password',
    passwordHint: 'At least 12 characters.',
    passwordMissing: (n: number) => `${n} more ${n === 1 ? 'character' : 'characters'} to go.`,
    passwordEnough: '✓ Long enough.',
    phone: 'Mobile number (WhatsApp)',
    phonePlaceholder: '0812 3456 7890',
    phoneHint: 'So the Pralon team can contact you about your piping needs.',
    salesContact: 'I agree to be contacted by the Pralon team about my piping needs.',
    salesContactHint: 'You can change this any time in Account.',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
  },

  errors: {
    invalid: 'Email or password does not match.',
    emailTaken: 'This email is already registered. Try signing in with it.',
    weakPassword: 'Password must be at least 12 characters.',
    phoneInvalid:
      'That mobile number is not valid. Use an Indonesian mobile number, e.g. 0812 3456 7890.',
    rateLimited: 'Too many attempts. Please try again in a few minutes.',
    generic: 'Unable to continue right now. Please try again shortly.',
  },
};

export function authCopy(locale: Locale): CopyShape<typeof AUTH_COPY> {
  return pickCopy(locale, AUTH_COPY, AUTH_COPY_EN);
}
