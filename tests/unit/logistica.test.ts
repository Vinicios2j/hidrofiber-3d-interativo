import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES, renderTemplate } from '../../src/logistics/notifications.ts';
import { buildPdf } from '../../src/logistics/pdf.ts';
import { receiptPdf } from '../../src/logistics/receiptPdf.ts';
import { seedState } from '../../src/logistics/seed.ts';
import {
  alreadyNotified,
  checkReceipt,
  dashboard,
  deserialize,
  logisticsReducer,
  nextPendingIndex,
  serialize,
  validateOrder,
  type LogisticsAction,
  type OrderInput,
  type ReceiptInput,
} from '../../src/logistics/store.ts';
import type { LogisticsState, Receipt } from '../../src/logistics/types.ts';
import {
  cpfProblem,
  cpfWithCheckDigits,
  formatAddress,
  isValidCpf,
  maskCpf,
  normalizeName,
  normalizePhoneE164,
  phoneProblem,
  wazeUrl,
  whatsappUrl,
} from '../../src/logistics/validation.ts';

const AT = '2026-12-12T12:00:00.000Z';
const run = (s: LogisticsState, ...acts: LogisticsAction[]) => acts.reduce(logisticsReducer, s);

const INPUT: OrderInput = {
  product: 'Spa New Vancouver',
  quantity: 1,
  seller: 'Ana Demo (vendas)',
  customerName: 'Joana  Teste',
  phone: '(11) 91234-5678',
  cpf: cpfWithCheckDigits('987654321'),
  cep: '06500-000',
  street: 'Rua Exemplo',
  number: '10',
  complement: '',
  district: 'Centro',
  city: 'Santana de Parnaíba',
  uf: 'SP',
};

describe('CPF', () => {
  it('aceita CPFs com dígitos verificadores corretos', () => {
    expect(isValidCpf('111.444.777-35')).toBe(true);
    expect(isValidCpf('52998224725')).toBe(true);
  });
  it('rejeita tamanho errado, repetidos e verificadores errados', () => {
    expect(cpfProblem('123')).toMatch(/11 dígitos/);
    expect(cpfProblem('111.111.111-11')).toMatch(/iguais/);
    expect(cpfProblem('111.444.777-36')).toMatch(/verificadores/);
    expect(cpfProblem('111.444.777-25')).toMatch(/verificadores/);
    for (let d = 0; d <= 9; d++) expect(isValidCpf(String(d).repeat(11))).toBe(false);
  });
  it('máscara não expõe o CPF completo', () => {
    const m = maskCpf('11144477735');
    expect(m).toBe('***.444.777-**');
    expect(m).not.toContain('111');
    expect(m).not.toContain('35');
  });
});

describe('telefone, endereço e links', () => {
  it('normaliza telefone para 55+DDD+número', () => {
    expect(normalizePhoneE164('(11) 91234-5678')).toBe('5511912345678');
    expect(normalizePhoneE164('+55 19 3333-4444')).toBe('551933334444');
    expect(phoneProblem('1191234567')).toBeNull();
    expect(phoneProblem('11 81234-5678')).toMatch(/começar com 9/);
    expect(normalizePhoneE164('123')).toBeNull();
  });
  it('Waze usa URLSearchParams com o endereço completo, ou ll quando há coordenadas', () => {
    const a = { street: 'Rua A & B', number: '10', complement: 'casa 2', district: 'Centro', city: 'Bofete', uf: 'SP', cep: '18590000' };
    const u = new URL(wazeUrl(a));
    expect(u.origin + u.pathname).toBe('https://waze.com/ul');
    expect(u.searchParams.get('q')).toBe(formatAddress(a));
    expect(u.searchParams.get('q')).toContain('Rua A & B, 10, casa 2 - Centro, Bofete - SP, 18590-000');
    expect(u.searchParams.get('navigate')).toBe('yes');
    const c = new URL(wazeUrl(a, { lat: -23.1, lng: -48.2 }));
    expect(c.searchParams.get('ll')).toBe('-23.1,-48.2');
    expect(c.searchParams.has('q')).toBe(false);
  });
  it('WhatsApp usa número normalizado', () => {
    expect(whatsappUrl('5511912345678', 'oi')).toBe('https://wa.me/5511912345678?text=oi');
  });
});

describe('pedido (vendas)', () => {
  it('valida todos os campos', () => {
    const e = validateOrder({ ...INPUT, customerName: 'Joana', phone: '1', cpf: '000', cep: '1', street: '', number: '', district: '', city: '', uf: 'XX', quantity: 0, seller: '', product: '' });
    expect(Object.keys(e).sort()).toEqual(['cep', 'city', 'cpf', 'customerName', 'district', 'number', 'phone', 'product', 'quantity', 'seller', 'street', 'uf'].sort());
    expect(validateOrder(INPUT)).toEqual({});
  });
  it('cria aguardando confirmação e o vendedor confirma', () => {
    let s = run(seedState(), { type: 'order/create', input: INPUT, id: 'n1', at: AT });
    const o = s.orders[0];
    expect(o).toMatchObject({ id: 'n1', code: 'PED-1005', status: 'aguardando', addressReviewed: false });
    expect(o.customer.phone).toBe('5511912345678');
    expect(o.customer.name).toBe('Joana Teste');
    expect(o.customer.cpfMasked).toBe(maskCpf(INPUT.cpf));
    expect(s.cpfs.n1).toBe(INPUT.cpf);
    s = run(s, { type: 'order/confirm', orderId: 'n1', seller: 'Bruno Demo (vendas)', at: AT });
    expect(s.orders[0]).toMatchObject({ status: 'confirmado', seller: 'Bruno Demo (vendas)', addressReviewed: true });
    // confirmar de novo não muda nada
    expect(run(s, { type: 'order/confirm', orderId: 'n1', seller: 'X', at: AT })).toBe(s);
  });
});

function routed(): LogisticsState {
  return run(
    seedState(),
    { type: 'route/create', id: 'r1', date: '2026-12-12', driver: 'Carlos Demo', vehicle: 'Van', orderIds: ['demo-1', 'demo-2', 'demo-3', 'demo-4'], at: AT },
  );
}

describe('expedição', () => {
  it('só aceita pedidos confirmados e permite reordenar', () => {
    let s = routed();
    expect(s.route!.orderIds).toEqual(['demo-1', 'demo-2', 'demo-3']); // demo-4 aguarda confirmação
    s = run(s, { type: 'route/move', from: 2, to: 0 });
    expect(s.route!.orderIds).toEqual(['demo-3', 'demo-1', 'demo-2']);
    s = run(s, { type: 'route/move', from: 0, to: 5 }); // fora do limite: ignora
    expect(s.route!.orderIds).toEqual(['demo-3', 'demo-1', 'demo-2']);
    s = run(s, { type: 'route/confirm', at: AT });
    expect(s.route!.status).toBe('confirmada');
    expect(s.orders.filter((o) => o.status === 'expedicao').map((o) => o.id).sort()).toEqual(['demo-1', 'demo-2', 'demo-3']);
    // depois de confirmado não reordena
    expect(run(s, { type: 'route/move', from: 0, to: 1 }).route!.orderIds).toEqual(['demo-3', 'demo-1', 'demo-2']);
  });
  it('não cria segundo roteiro enquanto o atual não terminou', () => {
    const s = routed();
    expect(run(s, { type: 'route/create', id: 'r2', date: 'x', driver: 'd', vehicle: 'v', orderIds: ['demo-1'], at: AT })).toBe(s);
  });
});

const sig = 'data:image/png;base64,AAAA';
function receipt(orderId: string, code: string): Receipt {
  return { id: `rc-${orderId}`, orderId, orderCode: code, product: 'P', quantity: 1, driver: 'Carlos Demo', vehicle: 'Van', receiverName: 'X Y', receiverCpfMasked: '***.444.777-**', relation: 'titular', reviewNotes: [], notes: '', at: AT, status: 'entregue' };
}

describe('motorista', () => {
  it('fluxo: começar, chegar, concluir, ocorrência, avançar até concluir a rota', () => {
    let s = run(routed(), { type: 'route/confirm', at: AT }, { type: 'route/start', at: AT });
    expect(s.route!.status).toBe('em_andamento');
    expect(s.orders.filter((o) => o.status === 'em_rota')).toHaveLength(3);
    // sem desfecho não avança
    expect(run(s, { type: 'route/next', at: AT })).toBe(s);
    s = run(s, { type: 'stop/arrive', orderId: 'demo-1', at: AT, location: null });
    expect(s.route!.stops['demo-1'].arrivedAt).toBe(AT);
    expect(s.orders.find((o) => o.id === 'demo-1')!.status).toBe('em_rota'); // chegar não conclui
    s = run(s, { type: 'stop/complete', receipt: receipt('demo-1', 'PED-1001'), signature: sig, cpfFull: '11144477735' });
    expect(s.orders.find((o) => o.id === 'demo-1')!.status).toBe('entregue');
    expect(s.signatures['rc-demo-1']).toBe(sig);
    expect(JSON.stringify(s.receipts)).not.toContain('11144477735');
    s = run(s, { type: 'route/next', at: AT });
    expect(s.route!.current).toBe(1);
    // observação não encerra a parada
    s = run(s, { type: 'stop/occurrence', occurrence: { id: 'o0', orderId: 'demo-2', kind: 'observacao', note: 'portão azul', at: AT } });
    expect(s.route!.stops['demo-2'].outcome).toBeUndefined();
    s = run(s, { type: 'stop/occurrence', occurrence: { id: 'o1', orderId: 'demo-2', kind: 'cliente_ausente', note: '', at: AT } });
    expect(s.orders.find((o) => o.id === 'demo-2')!.status).toBe('ocorrencia');
    s = run(s, { type: 'route/next', at: AT });
    expect(s.route!.current).toBe(2);
    s = run(s, { type: 'stop/complete', receipt: receipt('demo-3', 'PED-1003'), signature: sig, cpfFull: '' });
    // concluir de novo é ignorado
    expect(run(s, { type: 'stop/complete', receipt: receipt('demo-3', 'PED-1003'), signature: sig, cpfFull: '' })).toBe(s);
    s = run(s, { type: 'route/next', at: AT });
    expect(s.route!.status).toBe('concluida');
    const d = dashboard(s);
    expect(d).toMatchObject({ concluidas: 2, ocorrencias: 1, emRota: 0, pendentes: 1, routeProgress: 1 });
    expect(nextPendingIndex(s.route!)).toBe(-1);
    s = run(s, { type: 'route/archive', at: AT });
    expect(s.route).toBeNull();
  });
});

describe('comprovante', () => {
  const order = seedState().orders[0]; // Helena Prado, CPF 111.444.777-35
  const base: ReceiptInput = { receiverName: 'Helena Prado', cpf: '111.444.777-35', relation: 'titular', authorizedBy: '', authorizationMeans: '', notes: '', hasSignature: true, reviewAcknowledged: false };
  it('titular com dados iguais (nome normalizado) passa sem divergência', () => {
    const r = checkReceipt({ ...base, receiverName: '  helena   PRADO ' }, order, '11144477735');
    expect(r).toEqual({ errors: {}, divergences: [] });
    expect(normalizeName('Lúcia  Andrade')).toBe('lucia andrade');
  });
  it('CPF inválido e assinatura vazia bloqueiam', () => {
    const r = checkReceipt({ ...base, cpf: '111.444.777-00', hasSignature: false }, order, '11144477735');
    expect(r.errors.cpf).toBeTruthy();
    expect(r.errors.signature).toBeTruthy();
  });
  it('divergência de titular exige revisão (sem acusar fraude)', () => {
    const r = checkReceipt({ ...base, cpf: '529.982.247-25', receiverName: 'Helena Souza' }, order, '11144477735');
    expect(r.divergences).toHaveLength(2);
    expect(r.errors.review).toMatch(/revise/);
    expect(JSON.stringify(r)).not.toMatch(/fraude/i);
    const ok = checkReceipt({ ...base, cpf: '529.982.247-25', receiverName: 'Helena Souza', reviewAcknowledged: true }, order, '11144477735');
    expect(ok.errors).toEqual({});
  });
  it('sem CPF no cadastro (após recarregar) a comparação pede revisão', () => {
    expect(checkReceipt(base, order, undefined).divergences[0]).toMatch(/não está disponível/);
  });
  it('terceiro autorizado exige autorização e CPF próprio válido, não o do comprador', () => {
    const t = { ...base, relation: 'terceiro' as const, receiverName: 'Paulo Vizinho', cpf: '390.533.447-05' };
    expect(Object.keys(checkReceipt(t, order, '11144477735').errors).sort()).toEqual(['authorizationMeans', 'authorizedBy']);
    const ok = checkReceipt({ ...t, authorizedBy: 'Helena Prado', authorizationMeans: 'mensagem ao vendedor' }, order, '11144477735');
    expect(ok).toEqual({ errors: {}, divergences: [] });
  });
});

describe('persistência e reset', () => {
  it('não salva CPF completo nem assinatura e recupera CPFs fictícios do seed', () => {
    let s = run(seedState(), { type: 'order/create', input: INPUT, id: 'n1', at: AT });
    s = { ...s, signatures: { x: sig } };
    const raw = serialize(s);
    expect(raw).not.toContain(INPUT.cpf);
    expect(raw).not.toContain('11144477735');
    expect(raw).not.toContain(sig);
    const back = deserialize(raw)!;
    expect(back.cpfs['demo-1']).toBe('11144477735');
    expect(back.cpfs.n1).toBeUndefined();
    expect(back.signatures).toEqual({});
    expect(deserialize('{lixo')).toBeNull();
    expect(deserialize(JSON.stringify({ version: 9 }))).toBeNull();
  });
  it('reset volta aos dados de demonstração', () => {
    const s = run(seedState(), { type: 'order/create', input: INPUT, id: 'n1', at: AT }, { type: 'demo/reset' });
    expect(s.orders.map((o) => o.id)).toEqual(['demo-1', 'demo-2', 'demo-3', 'demo-4']);
  });
});

describe('notificações e PDF', () => {
  it('modelo preenche variáveis; previsão vazia vira "a confirmar"', () => {
    const t = renderTemplate(DEFAULT_TEMPLATES.saiu_para_entrega, { cliente: 'Helena', pedido: 'PED-1', produto: 'Spa', previsao: '' });
    expect(t).toBe('Olá, Helena! O pedido PED-1 (Spa) saiu para entrega hoje. Janela prevista: a confirmar.');
  });
  it('duplicidade local: mesmo tipo e pedido já registrado', () => {
    const s = run(seedState(), { type: 'notify/log', entry: { id: 'n', at: AT, orderId: 'demo-1', type: 'saiu_para_entrega', to: 'x', channel: 'local', status: 'simulado' } });
    expect(alreadyNotified(s, 'saiu_para_entrega', 'demo-1')).toBe(true);
    expect(alreadyNotified(s, 'entrega_concluida', 'demo-1')).toBe(false);
    const f = run(seedState(), { type: 'notify/log', entry: { id: 'n', at: AT, orderId: 'demo-1', type: 'saiu_para_entrega', to: 'x', channel: 'local', status: 'falhou' } });
    expect(alreadyNotified(f, 'saiu_para_entrega', 'demo-1')).toBe(false);
  });
  it('PDF válido com xref correto, marca demonstrativa, CPF mascarado e imagem', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const r: Receipt = { ...receipt('demo-1', 'PED-1001'), id: '6f1c0a52-aaaa-4bbb-8ccc-123456789abc', receiverName: 'Helena Prado (ação) \\ teste' };
    const bytes = receiptPdf(r, { jpeg, width: 2, height: 1, drawWidth: 200 });
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('SEM VALOR DE COMPROVANTE REAL');
    expect(text).toContain('6f1c0a52-aaaa-4bbb-8ccc-123456789abc');
    expect(text).toContain('***.444.777-**');
    expect(text).toContain('Helena Prado \\(a\xe7\xe3o\\) \\\\ teste');
    expect(text).toContain('/Filter /DCTDecode');
    // offsets do xref apontam para "N 0 obj"
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const offs = text.slice(start).split('\n').slice(3, 10).map((l) => Number(l.slice(0, 10)));
    offs.forEach((o, i) => expect(text.slice(o, o + 7)).toBe(`${i + 1} 0 obj`));
  });
  it('PDF sem imagem também é válido', () => {
    const t = new TextDecoder('latin1').decode(buildPdf([{ text: 'oi' }]));
    expect(t).toContain('/Size 7');
    expect(t).not.toContain('/XObject');
  });
});
