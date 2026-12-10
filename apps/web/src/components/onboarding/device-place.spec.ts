/**
 * P40-52 — titik perangkat hanya ikut terkirim bila lokasi diizinkan, dan selalu sudah dibulatkan.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  coarsePoint,
  devicePlaceHeaders,
  forgetDevicePoint,
  rememberDevicePoint,
} from './device-place';
import { LOCATION_LS_KEY } from './onboarding-api';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('titik perangkat', () => {
  it('dibulatkan 0,01° sebelum disimpan — posisi persisnya tidak pernah meninggalkan browser', () => {
    expect(coarsePoint(-6.288412, 106.717935)).toBe('-6.29,106.72');
    expect(coarsePoint(Number.NaN, 106.7)).toBeNull();
    expect(coarsePoint(-6.3, 200)).toBeNull();
  });

  it('header hanya ada bila lokasi diizinkan dan titiknya sudah terbaca', () => {
    rememberDevicePoint(-6.288412, 106.717935);
    expect(devicePlaceHeaders()).toEqual({});

    localStorage.setItem(LOCATION_LS_KEY, 'granted');
    expect(devicePlaceHeaders()).toEqual({ 'x-snouty-place': '-6.29,106.72' });

    localStorage.setItem(LOCATION_LS_KEY, 'denied');
    expect(devicePlaceHeaders()).toEqual({});
  });

  it('titik yang dilupakan tidak ikut terkirim lagi', () => {
    localStorage.setItem(LOCATION_LS_KEY, 'granted');
    rememberDevicePoint(-6.3, 106.7);
    forgetDevicePoint();
    expect(devicePlaceHeaders()).toEqual({});
  });
});
