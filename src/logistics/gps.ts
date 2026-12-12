/**
 * Links de navegação por provedor — formatos conferidos na documentação oficial em 2026-12-12:
 * - Waze: https://developers.google.com/waze/deeplinks — https://waze.com/ul?q=<endereço>&navigate=yes
 *   (ou ll=lat,lng com coordenadas verificadas). Uma parada por vez; sem paradas intermediárias documentadas.
 * - Google Maps: https://developers.google.com/maps/documentation/urls/get-started —
 *   https://www.google.com/maps/dir/?api=1&destination=<endereço>&travelmode=driving&dir_action=navigate.
 *   Abre o app no Android/iOS se instalado; senão, o navegador.
 * - Apple Maps (URLs unificadas, iOS 18.4+/macOS 15.4+): https://maps.apple.com/directions?destination=<endereço>&mode=driving.
 *   A documentação não descreve alternativa web em aparelhos não Apple → só oferecido em iPhone/iPad/Mac.
 * - HERE WeGo: https://docs.here.com/wego-pro/docs/share-route-dl.md — share.here.com/r/<lat,lng> exige
 *   COORDENADAS; endereço em texto não é documentado. Sem coordenadas verificadas, fica indisponível
 *   (nunca inventamos coordenadas).
 * Paradas múltiplas: não usadas — a sequência fica no sistema e cada parada abre uma navegação.
 */
import { formatAddress, type AddressLike } from './validation.ts';

export type GpsProvider = 'waze' | 'google' | 'apple' | 'here' | 'copiar';
export const GPS_PROVIDERS: GpsProvider[] = ['waze', 'google', 'apple', 'here', 'copiar'];
export const GPS_LABEL: Record<GpsProvider, string> = {
  waze: 'Waze',
  google: 'Google Maps',
  apple: 'Apple Maps',
  here: 'HERE WeGo',
  copiar: 'Copiar endereço',
};

export interface Coords {
  lat: number;
  lng: number;
  /** só coordenadas conferidas por alguém; nunca estimadas */
  verified: true;
}

export const isApplePlatform = (ua: string) => /iPhone|iPad|iPod|Macintosh/.test(ua);

export function gpsAvailability(p: GpsProvider, opts: { coords?: Coords | null; userAgent: string }): { ok: boolean; reason?: string } {
  if (p === 'apple' && !isApplePlatform(opts.userAgent)) return { ok: false, reason: 'Apple Maps só em iPhone, iPad ou Mac (iOS 18.4+ / macOS 15.4+).' };
  if (p === 'here' && !opts.coords) return { ok: false, reason: 'HERE WeGo exige coordenadas verificadas; este endereço não tem. Use outro provedor ou copie o endereço.' };
  return { ok: true };
}

export function navigationUrl(p: GpsProvider, address: AddressLike, coords?: Coords | null): string | null {
  const dest = formatAddress(address);
  const ll = coords ? `${coords.lat},${coords.lng}` : null;
  if (p === 'waze') return `https://waze.com/ul?${new URLSearchParams(ll ? { ll, navigate: 'yes' } : { q: dest, navigate: 'yes' })}`;
  if (p === 'google') return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: ll ?? dest, travelmode: 'driving', dir_action: 'navigate' })}`;
  if (p === 'apple') return `https://maps.apple.com/directions?${new URLSearchParams({ destination: ll ?? dest, mode: 'driving' })}`;
  if (p === 'here') return ll ? `https://share.here.com/r/${ll}?m=d` : null;
  return null;
}
