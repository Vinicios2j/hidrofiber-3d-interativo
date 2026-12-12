import { describe, expect, it } from 'vitest';
import { gpsAvailability, navigationUrl } from '../../src/logistics/gps.ts';

const addr = { street: 'Rua São João & Cia', number: '12', complement: 'Casa #2', district: 'Centro', city: 'Itu', uf: 'SP', cep: '13300000' };
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)';

describe('links de navegação', () => {
  it('Waze: endereço completo codificado, navigate=yes', () => {
    const u = new URL(navigationUrl('waze', addr)!);
    expect(u.origin + u.pathname).toBe('https://waze.com/ul');
    expect(u.searchParams.get('q')).toBe('Rua São João & Cia, 12, Casa #2 - Centro, Itu - SP, 13300-000, Brasil');
    expect(u.searchParams.get('navigate')).toBe('yes');
    expect(navigationUrl('waze', addr)).not.toMatch(/[ #&]Cia/); // nada sem codificar
  });
  it('Google Maps: api=1, destino, carro, navegação', () => {
    const u = new URL(navigationUrl('google', addr)!);
    expect(u.origin + u.pathname).toBe('https://www.google.com/maps/dir/');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ api: '1', travelmode: 'driving', dir_action: 'navigate' });
    expect(u.searchParams.get('destination')).toContain('Rua São João & Cia, 12');
  });
  it('Apple Maps: só em aparelho Apple', () => {
    expect(new URL(navigationUrl('apple', addr)!).searchParams.get('mode')).toBe('driving');
    expect(gpsAvailability('apple', { userAgent: ANDROID }).ok).toBe(false);
    expect(gpsAvailability('apple', { userAgent: IPHONE }).ok).toBe(true);
  });
  it('HERE: sem coordenadas verificadas não gera link (nunca inventa)', () => {
    expect(navigationUrl('here', addr)).toBeNull();
    expect(gpsAvailability('here', { userAgent: ANDROID }).ok).toBe(false);
    expect(navigationUrl('here', addr, { lat: -23.26, lng: -47.3, verified: true })).toBe('https://share.here.com/r/-23.26,-47.3?m=d');
  });
  it('coordenadas verificadas têm prioridade; copiar não gera link', () => {
    expect(new URL(navigationUrl('waze', addr, { lat: -23.26, lng: -47.3, verified: true })!).searchParams.get('ll')).toBe('-23.26,-47.3');
    expect(navigationUrl('copiar', addr)).toBeNull();
  });
});
