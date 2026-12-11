import type { InletSpec, Vec3 } from '../model/types.ts';
import type { Capsule } from '../occupants/body.ts';
import type { CavityLookup } from './cavity.ts';
import { GRAVITY, impactTime, positionAt } from './inlet.ts';

/**
 * Simulação ILUSTRATIVA de filetes, respingos, bolhas e ondulações. Não é CFD nem cálculo
 * hidráulico. Determinística: passo fixo (1/120 s) com acumulador e PRNG com semente, logo
 * o resultado depende do tempo decorrido e não do FPS. Todos os buffers são alocados no
 * construtor e reutilizados (nenhuma alocação por quadro).
 */

export const SIM_STEP = 1 / 120;
/** Máximo de subpassos por quadro (aba voltando do segundo plano não "explode"). */
export const MAX_SUBSTEPS = 12;
/** Ondulações "grandes" (impacto do filete, deslocamento) e "pequenas" (bolhas). */
export const BIG_RIPPLES = 8;
export const SMALL_RIPPLES = 16;
export const RIPPLE_SLOTS = BIG_RIPPLES + SMALL_RIPPLES;

export interface SimJet {
  position: Vec3;
  /** Normal apontando para dentro da cavidade. */
  normal: Vec3;
}

export interface SimCapacity {
  drops: number;
  splashes: number;
  bubbles: number;
}

export interface SimInput {
  /** Altura atual da superfície exibida (m). */
  levelY: number;
  /** Há água (nível > 0). */
  hasWater: boolean;
  /** Entrada de água ligada. */
  inflow: boolean;
  /** Hidromassagem ligada. */
  massage: boolean;
}

/** Pool de partículas em estrutura de arrays; índice circular sobrescreve a mais antiga. */
export class ParticlePool {
  readonly capacity: number;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  /** Vida restante (s); ≤ 0 = livre. */
  readonly life: Float32Array;
  readonly size: Float32Array;
  private cursor = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.px = new Float32Array(capacity);
    this.py = new Float32Array(capacity);
    this.pz = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): number {
    if (this.capacity === 0) return -1;
    // procura uma vaga livre a partir do cursor; se não houver, sobrescreve a do cursor
    let i = this.cursor;
    for (let k = 0; k < this.capacity; k++) {
      const j = (this.cursor + k) % this.capacity;
      if (this.life[j] <= 0) {
        i = j;
        break;
      }
    }
    this.cursor = (i + 1) % this.capacity;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.life[i] = life;
    this.size[i] = size;
    return i;
  }

  kill(i: number) {
    this.life[i] = 0;
  }

  clear() {
    this.life.fill(0);
  }

  get alive(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.life[i] > 0) n++;
    return n;
  }
}

/** PRNG determinístico (mulberry32). */
export function makeRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface StreamState {
  /** Tempo de voo visível: início (cauda) e fim (cabeça) do filete, em s ao longo da trajetória. */
  tStart: number;
  tEnd: number;
  /** Tempo de voo até o impacto no nível atual. */
  tImpact: number;
  /** O filete está atingindo a superfície/fundo neste instante. */
  impacting: boolean;
  /** Ponto de impacto. */
  impact: Vec3;
}

interface BodyBound {
  cx: number;
  cy: number;
  cz: number;
  r2: number;
  caps: Capsule[];
}

export class FluidSim {
  readonly drops: ParticlePool;
  readonly splashes: ParticlePool;
  readonly bubbles: ParticlePool;
  /** [x, z, t0, amp] por ondulação; t0 muito negativo = vaga livre. */
  readonly ripples = new Float32Array(RIPPLE_SLOTS * 4);
  readonly streams: StreamState[];
  time = 0;
  /** Fração de jatos submersos ativos (0..1), usada para a turbulência da superfície. */
  activeJetFraction = 0;
  activeJets = 0;
  private acc = 0;
  private rng: () => number;
  private bigCursor = 0;
  private smallCursor = 0;
  private lastSmallRipple = -1;
  private flowAge: number[];
  private stopAge: number[];
  private dropAcc: number[];
  private splashAcc: number[];
  private rippleAcc: number[];
  private bubbleAcc = 0;
  private bodies: BodyBound[] = [];
  private readonly inlets: InletSpec[];
  private readonly jets: SimJet[];
  private readonly look: CavityLookup;
  private readonly tmp: Vec3 = [0, 0, 0];

  constructor(opts: { inlets: InletSpec[]; jets: SimJet[]; look: CavityLookup; capacity: SimCapacity; seed?: number }) {
    this.inlets = opts.inlets;
    this.jets = opts.jets;
    this.look = opts.look;
    this.drops = new ParticlePool(opts.capacity.drops);
    this.splashes = new ParticlePool(opts.capacity.splashes);
    this.bubbles = new ParticlePool(opts.capacity.bubbles);
    this.rng = makeRng(opts.seed ?? 1);
    for (let i = 0; i < RIPPLE_SLOTS; i++) this.ripples[i * 4 + 2] = -1000;
    const n = this.inlets.length;
    this.flowAge = new Array(n).fill(0);
    this.stopAge = new Array(n).fill(Infinity);
    this.dropAcc = new Array(n).fill(0);
    this.splashAcc = new Array(n).fill(0);
    this.rippleAcc = new Array(n).fill(0);
    this.streams = this.inlets.map(() => ({ tStart: 0, tEnd: 0, tImpact: 0, impacting: false, impact: [0, 0, 0] as Vec3 }));
  }

  /** Corpos dos ocupantes atuais (bolhas e respingos não atravessam os manequins). */
  setBodies(bodies: Capsule[][]) {
    this.bodies = bodies.map((caps) => {
      let cx = 0, cy = 0, cz = 0;
      for (const c of caps) {
        cx += (c.a[0] + c.b[0]) / 2;
        cy += (c.a[1] + c.b[1]) / 2;
        cz += (c.a[2] + c.b[2]) / 2;
      }
      cx /= caps.length;
      cy /= caps.length;
      cz /= caps.length;
      let r = 0;
      for (const c of caps) for (const p of [c.a, c.b]) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz) + c.radius);
      return { cx, cy, cz, r2: r * r, caps };
    });
  }

  /** Onda de deslocamento local (ex.: ocupante entrando/saindo). */
  disturb(x: number, z: number, amp: number) {
    this.addRipple(true, x, z, amp);
  }

  private addRipple(big: boolean, x: number, z: number, amp: number) {
    const slot = big ? this.bigCursor++ % BIG_RIPPLES : BIG_RIPPLES + (this.smallCursor++ % SMALL_RIPPLES);
    this.ripples[slot * 4] = x;
    this.ripples[slot * 4 + 1] = z;
    this.ripples[slot * 4 + 2] = this.time;
    this.ripples[slot * 4 + 3] = amp;
  }

  private insideBody(x: number, y: number, z: number, pad: number): boolean {
    for (const b of this.bodies) {
      const dx = x - b.cx, dy = y - b.cy, dz = z - b.cz;
      if (dx * dx + dy * dy + dz * dz > b.r2) continue;
      for (const c of b.caps) {
        const ax = c.a[0], ay = c.a[1], az = c.a[2];
        const ex = c.b[0] - ax, ey = c.b[1] - ay, ez = c.b[2] - az;
        const l2 = ex * ex + ey * ey + ez * ez;
        let t = l2 > 0 ? ((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + ex * t - x, qy = ay + ey * t - y, qz = az + ez * t - z;
        const rr = c.radius + pad;
        if (qx * qx + qy * qy + qz * qz < rr * rr) return true;
      }
    }
    return false;
  }

  /** Avança pelo tempo real decorrido dt (s), em subpassos fixos. Devolve o nº de subpassos. */
  advance(dt: number, input: SimInput): number {
    if (!(dt > 0)) return 0;
    this.acc += dt;
    let n = 0;
    while (this.acc >= SIM_STEP - 1e-9 && n < MAX_SUBSTEPS) {
      this.step(SIM_STEP, input);
      this.acc -= SIM_STEP;
      n++;
    }
    if (n === MAX_SUBSTEPS && this.acc > SIM_STEP) this.acc = 0; // descarta atraso excessivo
    this.updateStreams(input);
    return n;
  }

  private updateStreams(input: SimInput) {
    for (let k = 0; k < this.inlets.length; k++) {
      const inlet = this.inlets[k];
      const st = this.streams[k];
      st.tImpact = impactTime(inlet, input.hasWater ? input.levelY : this.look.floor, this.look.floor);
      st.tEnd = Math.min(st.tImpact, this.flowAge[k]);
      st.tStart = Math.min(st.tImpact, Number.isFinite(this.stopAge[k]) ? this.stopAge[k] : 0);
      st.impacting = st.tEnd >= st.tImpact - 1e-6 && st.tStart < st.tImpact;
      positionAt(inlet, st.tImpact, st.impact);
    }
  }

  private step(h: number, input: SimInput) {
    this.time += h;
    const rng = this.rng;
    const look = this.look;
    const surfaceY = input.hasWater ? input.levelY : look.floor;

    // ---- filetes de entrada -------------------------------------------------------
    for (let k = 0; k < this.inlets.length; k++) {
      const inlet = this.inlets[k];
      if (input.inflow) {
        if (Number.isFinite(this.stopAge[k])) {
          // religou: novo filete a partir da bica
          this.stopAge[k] = Infinity;
          this.flowAge[k] = 0;
        }
        this.flowAge[k] += h;
      } else if (!Number.isFinite(this.stopAge[k])) {
        this.stopAge[k] = 0; // a água já lançada continua caindo
      } else {
        this.stopAge[k] += h;
      }
      const tImpact = impactTime(inlet, surfaceY, look.floor);
      const flowing = input.inflow;
      const reached = this.flowAge[k] >= tImpact && (!Number.isFinite(this.stopAge[k]) || this.stopAge[k] < tImpact);

      // gotas ao longo do filete (brilho/quebra), nascem na bica
      if (flowing && this.drops.capacity > 0) {
        this.dropAcc[k] += h * (this.drops.capacity / Math.max(0.12, tImpact) / this.inlets.length) * 0.9;
        while (this.dropAcc[k] >= 1) {
          this.dropAcc[k] -= 1;
          const j = 0.05;
          this.drops.spawn(
            inlet.origin[0],
            inlet.origin[1],
            inlet.origin[2],
            inlet.velocity[0] * (1 + (rng() - 0.5) * 0.04) + (rng() - 0.5) * j,
            inlet.velocity[1] + (rng() - 0.5) * j,
            inlet.velocity[2] * (1 + (rng() - 0.5) * 0.04) + (rng() - 0.5) * j,
            2,
            0.004 + rng() * 0.004,
          );
        }
      }

      if (reached) {
        const p = positionAt(inlet, tImpact, this.tmp);
        const fall = Math.abs(inlet.velocity[1] - GRAVITY * tImpact);
        // respingos no ponto de impacto (maiores quando cai de mais alto)
        this.splashAcc[k] += h * (this.splashes.capacity / 0.9 / this.inlets.length);
        while (this.splashAcc[k] >= 1) {
          this.splashAcc[k] -= 1;
          const ang = rng() * Math.PI * 2;
          const sp = (0.15 + rng() * 0.35) * Math.min(1.4, 0.35 + fall * 0.25);
          const up = (0.4 + rng() * 0.9) * Math.min(1.3, 0.3 + fall * 0.22);
          this.splashes.spawn(p[0] + Math.cos(ang) * 0.01, p[1] + 0.003, p[2] + Math.sin(ang) * 0.01, Math.cos(ang) * sp + inlet.velocity[0] * 0.15, up, Math.sin(ang) * sp + inlet.velocity[2] * 0.15, 1.5, 0.003 + rng() * 0.004);
        }
        // ondas concêntricas nascendo no ponto de impacto
        this.rippleAcc[k] += h;
        if (input.hasWater && this.rippleAcc[k] >= 0.16) {
          this.rippleAcc[k] = 0;
          this.addRipple(true, p[0], p[2], 0.0028 + Math.min(0.003, fall * 0.0008));
        }
      }
    }

    // ---- gotas do filete -----------------------------------------------------------
    const d = this.drops;
    for (let i = 0; i < d.capacity; i++) {
      if (d.life[i] <= 0) continue;
      d.life[i] -= h;
      d.vy[i] -= GRAVITY * h;
      d.px[i] += d.vx[i] * h;
      d.py[i] += d.vy[i] * h;
      d.pz[i] += d.vz[i] * h;
      if (d.py[i] <= surfaceY || look.sdf(d.px[i], d.py[i], d.pz[i]) > -d.size[i] || this.insideBody(d.px[i], d.py[i], d.pz[i], d.size[i])) d.kill(i);
    }

    // ---- respingos -----------------------------------------------------------------
    const s = this.splashes;
    for (let i = 0; i < s.capacity; i++) {
      if (s.life[i] <= 0) continue;
      s.life[i] -= h;
      s.vy[i] -= GRAVITY * h;
      s.px[i] += s.vx[i] * h;
      s.py[i] += s.vy[i] * h;
      s.pz[i] += s.vz[i] * h;
      const r = s.size[i];
      if (
        (s.vy[i] < 0 && s.py[i] <= surfaceY) ||
        s.py[i] > look.top - 0.02 ||
        look.sdf(s.px[i], s.py[i], s.pz[i]) > -r ||
        s.py[i] < look.bottomAt(s.px[i], s.pz[i], s.py[i] + 0.05) + r ||
        this.insideBody(s.px[i], s.py[i], s.pz[i], r)
      )
        s.kill(i);
    }

    // ---- hidromassagem: bolhas apenas em jatos submersos ----------------------------
    let submerged = 0;
    if (input.hasWater) for (const j of this.jets) if (j.position[1] < input.levelY - 0.03) submerged++;
    this.activeJets = input.massage ? submerged : 0;
    this.activeJetFraction = this.jets.length ? this.activeJets / this.jets.length : 0;
    const b = this.bubbles;
    if (input.massage && submerged > 0 && b.capacity > 0) {
      // taxa por jato tal que o pool comporte ~1,4 s de vida média
      this.bubbleAcc += h * (b.capacity / 1.4);
      while (this.bubbleAcc >= 1) {
        this.bubbleAcc -= 1;
        // sorteia um jato submerso
        let pick = Math.floor(rng() * submerged);
        let jet: SimJet | null = null;
        for (const j of this.jets) {
          if (j.position[1] < input.levelY - 0.03) {
            if (pick-- === 0) {
              jet = j;
              break;
            }
          }
        }
        if (!jet) break;
        const n = jet.normal;
        const sp = 0.45 + rng() * 0.5;
        const x = jet.position[0] + n[0] * 0.025;
        const y = jet.position[1] + n[1] * 0.025;
        const z = jet.position[2] + n[2] * 0.025;
        if (this.insideBody(x, y, z, 0.004)) continue; // jato coberto pelas costas do ocupante
        b.spawn(x, y, z, n[0] * sp + (rng() - 0.5) * 0.12, n[1] * sp + (rng() - 0.5) * 0.12, n[2] * sp + (rng() - 0.5) * 0.12, 4, 0.0025 + rng() * rng() * 0.007);
      }
    } else {
      this.bubbleAcc = 0;
    }
    const drag = Math.exp(-4.5 * h);
    for (let i = 0; i < b.capacity; i++) {
      if (b.life[i] <= 0) continue;
      b.life[i] -= h;
      const r = b.size[i];
      b.vx[i] *= drag;
      b.vy[i] = b.vy[i] * drag + (1.3 + r * 60) * h; // empuxo: bolhas maiores sobem mais rápido
      b.vz[i] *= drag;
      const ox = b.px[i], oz = b.pz[i];
      b.px[i] += b.vx[i] * h + Math.sin(this.time * 9 + i) * 0.0006;
      b.py[i] += b.vy[i] * h;
      b.pz[i] += b.vz[i] * h + Math.cos(this.time * 8 + i * 1.7) * 0.0006;
      if (look.sdf(b.px[i], b.py[i], b.pz[i]) > -r) {
        // encosta na parede: volta e escorrega para cima
        b.px[i] = ox;
        b.pz[i] = oz;
        b.vx[i] *= -0.2;
        b.vz[i] *= -0.2;
      }
      if (!input.hasWater || b.py[i] >= input.levelY - r) {
        // estoura na superfície → pequena ondulação (limitada em frequência)
        if (input.hasWater && this.time - this.lastSmallRipple > 0.035) {
          this.lastSmallRipple = this.time;
          this.addRipple(false, b.px[i], b.pz[i], 0.0012 + r * 0.12);
        }
        b.kill(i);
        continue;
      }
      if (look.sdf(b.px[i], b.py[i], b.pz[i]) > -r || this.insideBody(b.px[i], b.py[i], b.pz[i], r)) b.kill(i);
    }
  }

  /** Remove todas as partículas e ondulações (troca de modelo/qualidade). */
  reset() {
    this.drops.clear();
    this.splashes.clear();
    this.bubbles.clear();
    for (let i = 0; i < RIPPLE_SLOTS; i++) this.ripples[i * 4 + 2] = -1000;
  }
}
