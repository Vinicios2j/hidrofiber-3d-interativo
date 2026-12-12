/**
 * Dados de demonstração — TODOS fictícios.
 * Endereços são inventados ("Rua Demonstrativa …") com CEP geral de cada cidade; não correspondem a
 * residências de ninguém. Telefones e CPFs são fictícios (CPFs de exemplo com dígitos verificadores válidos).
 */
import type { LogisticsState, Order } from './types.ts';
import { cpfWithCheckDigits, maskCpf } from './validation.ts';

export const PRODUCTS = ['Spa New Vancouver', 'Banheira de hidromassagem (demonstrativa)', 'Ofurô (demonstrativo)', 'Kit de manutenção (demonstrativo)'];
export const SELLERS = ['Ana Demo (vendas)', 'Bruno Demo (vendas)'];
export const DRIVERS = ['Carlos Demo', 'Diego Demo'];
export const VEHICLES = ['Caminhão baú — placa DEMO-1A23', 'Van — placa DEMO-4B56'];

/** Posição aproximada do centro das cidades, só para o mapa esquemático ilustrativo. */
export const CITY_POINTS: Record<string, { lat: number; lng: number }> = {
  'Santana de Parnaíba': { lat: -23.444, lng: -46.917 },
  Piracicaba: { lat: -22.725, lng: -47.649 },
  Bofete: { lat: -23.102, lng: -48.258 },
};

const SEED_CPFS: Record<string, string> = {
  'demo-1': cpfWithCheckDigits('111444777'),
  'demo-2': cpfWithCheckDigits('529982247'),
  'demo-3': cpfWithCheckDigits('390533447'),
  'demo-4': cpfWithCheckDigits('248438034'),
};

const T0 = '2026-12-10T13:00:00.000Z';

function order(id: string, code: string, o: Omit<Order, 'id' | 'code' | 'createdAt' | 'addressReviewed' | 'demo' | 'customer'> & { customer: { name: string; phone: string } }): Order {
  return {
    id,
    code,
    createdAt: T0,
    addressReviewed: o.status !== 'aguardando',
    demo: true,
    ...o,
    customer: { ...o.customer, cpfMasked: maskCpf(SEED_CPFS[id]) },
  };
}

export function seedOrders(): Order[] {
  return [
    order('demo-1', 'PED-1001', {
      product: 'Spa New Vancouver',
      quantity: 1,
      seller: SELLERS[0],
      customer: { name: 'Helena Prado', phone: '5511900000101' },
      address: { cep: '06500000', street: 'Rua Demonstrativa A', number: '100', complement: 'Endereço fictício', district: 'Centro', city: 'Santana de Parnaíba', uf: 'SP', demo: true },
      status: 'confirmado',
      confirmedAt: T0,
      window: '08h–11h',
    }),
    order('demo-2', 'PED-1002', {
      product: 'Ofurô (demonstrativo)',
      quantity: 1,
      seller: SELLERS[1],
      customer: { name: 'Rafael Moreira', phone: '5519900000202' },
      address: { cep: '13400000', street: 'Avenida Demonstrativa B', number: '200', complement: 'Endereço fictício', district: 'Centro', city: 'Piracicaba', uf: 'SP', demo: true },
      status: 'confirmado',
      confirmedAt: T0,
      window: '11h–14h',
    }),
    order('demo-3', 'PED-1003', {
      product: 'Banheira de hidromassagem (demonstrativa)',
      quantity: 1,
      seller: SELLERS[0],
      customer: { name: 'Lúcia Andrade', phone: '5515900000303' },
      address: { cep: '18590000', street: 'Rua Demonstrativa C', number: '300', complement: 'Endereço fictício', district: 'Centro', city: 'Bofete', uf: 'SP', demo: true },
      status: 'confirmado',
      confirmedAt: T0,
      window: '14h–18h',
    }),
    order('demo-4', 'PED-1004', {
      product: 'Kit de manutenção (demonstrativo)',
      quantity: 2,
      seller: null,
      customer: { name: 'Otávio Lins', phone: '5519900000404' },
      address: { cep: '13400000', street: 'Rua Demonstrativa D', number: '45', complement: 'Endereço fictício', district: 'Centro', city: 'Piracicaba', uf: 'SP', demo: true },
      status: 'aguardando',
      window: '',
    }),
  ];
}

export function seedCpfs(): Record<string, string> {
  return { ...SEED_CPFS };
}

export function seedState(): LogisticsState {
  return {
    version: 1,
    seq: 1005,
    orders: seedOrders(),
    route: null,
    occurrences: [],
    receipts: [],
    events: [{ id: 'ev-seed', at: T0, text: 'Dados de demonstração carregados (fictícios).' }],
    notifications: [],
    cpfs: seedCpfs(),
    signatures: {},
  };
}
