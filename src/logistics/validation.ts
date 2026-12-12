/** Validações e formatações locais (sem consulta a serviços externos). */

export const onlyDigits = (s: string) => s.replace(/\D+/g, '');

/** CPF: 11 dígitos, rejeita sequências repetidas e confere os dois dígitos verificadores. */
export function isValidCpf(input: string): boolean {
  const d = onlyDigits(input);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const n = [...d].map(Number);
  const dv = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += n[i] * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === n[9] && dv(10) === n[10];
}

export function cpfProblem(input: string): string | null {
  const d = onlyDigits(input);
  if (!d) return 'Informe o CPF.';
  if (d.length !== 11) return 'O CPF precisa ter 11 dígitos.';
  if (/^(\d)\1{10}$/.test(d)) return 'CPF com todos os dígitos iguais não é válido.';
  if (!isValidCpf(d)) return 'Dígitos verificadores do CPF não conferem.';
  return null;
}

/** Completa 9 dígitos-base com os verificadores (usado só para gerar CPFs fictícios de demonstração). */
export function cpfWithCheckDigits(base9: string): string {
  const n = [...onlyDigits(base9).slice(0, 9)].map(Number);
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += n[i] * (len + 1 - i);
    const r = (sum * 10) % 11;
    n.push(r === 10 ? 0 : r);
  }
  return n.join('');
}

export function formatCpf(input: string): string {
  const d = onlyDigits(input).slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/** Mascara o CPF exibindo só os dígitos centrais: ***.456.789-** */
export function maskCpf(input: string): string {
  const d = onlyDigits(input);
  if (d.length !== 11) return '***.***.***-**';
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

/** Normaliza nome para comparação: sem acentos, minúsculas, espaços simples. */
export function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Telefone brasileiro: DDD + 8 (fixo) ou 9 dígitos (celular iniciando em 9). Aceita +55. */
export function phoneProblem(input: string): string | null {
  let d = onlyDigits(input);
  if (!d) return 'Informe o telefone com DDD.';
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return 'Telefone precisa ter DDD + 8 ou 9 dígitos.';
  const ddd = Number(d.slice(0, 2));
  if (ddd < 11 || ddd > 99 || d[0] === '0' || d[1] === '0') return 'DDD inválido.';
  if (d.length === 11 && d[2] !== '9') return 'Celular com 11 dígitos deve começar com 9 após o DDD.';
  return null;
}

/** Número no formato internacional só com dígitos (ex.: 5511912345678), ou null se inválido. */
export function normalizePhoneE164(input: string): string | null {
  if (phoneProblem(input)) return null;
  let d = onlyDigits(input);
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  return `55${d}`;
}

export function formatPhone(input: string): string {
  let d = onlyDigits(input);
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return input;
}

export function maskPhone(e164: string): string {
  const d = onlyDigits(e164);
  return d.length > 6 ? `+${d.slice(0, 4)}•••••${d.slice(-2)}` : '•••';
}

export function cepProblem(input: string): string | null {
  const d = onlyDigits(input);
  if (!d) return 'Informe o CEP.';
  if (d.length !== 8) return 'O CEP precisa ter 8 dígitos.';
  if (/^0{8}$/.test(d)) return 'CEP inválido.';
  return null;
}
export const formatCep = (s: string) => onlyDigits(s).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');

export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

export interface AddressLike {
  street: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  uf: string;
  cep: string;
}

export function formatAddress(a: AddressLike): string {
  const comp = a.complement?.trim() ? `, ${a.complement.trim()}` : '';
  return `${a.street.trim()}, ${a.number.trim()}${comp} - ${a.district.trim()}, ${a.city.trim()} - ${a.uf}, ${formatCep(a.cep)}, Brasil`;
}

/** Link público do Waze para UMA parada (o Waze não importa várias paradas por deep link). */
export function wazeUrl(a: AddressLike, coords?: { lat: number; lng: number } | null): string {
  const p = new URLSearchParams();
  if (coords) p.set('ll', `${coords.lat},${coords.lng}`);
  else p.set('q', formatAddress(a));
  p.set('navigate', 'yes');
  return `https://waze.com/ul?${p.toString()}`;
}

export const telUrl = (e164: string) => `tel:+${onlyDigits(e164)}`;
export const whatsappUrl = (e164: string, text?: string) => `https://wa.me/${onlyDigits(e164)}${text ? `?${new URLSearchParams({ text }).toString()}` : ''}`;

export type FieldErrors<K extends string> = Partial<Record<K, string>>;
