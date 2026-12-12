import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type PointerEvent as RPointerEvent } from 'react';

export interface SignaturePadHandle {
  clear(): void;
  isEmpty(): boolean;
  /** PNG (data URL) do traçado com fundo transparente */
  toPng(): string | null;
}

/** Assinatura com Pointer Events: funciona com dedo, caneta e mouse. */
export const SignaturePad = forwardRef<SignaturePadHandle, { onChange?: (hasInk: boolean) => void; label: string }>(function SignaturePad({ onChange, label }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<number | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const ink = useRef(0); // comprimento total do traçado em px CSS
  const [hasInk, setHasInk] = useState(false);

  const setup = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.max(1, Math.round(r.width * dpr));
    c.height = Math.max(1, Math.round(r.height * dpr));
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 2.4;
    g.strokeStyle = '#0b2a20';
  }, []);

  // o canvas pode nascer dentro de um diálogo ainda fechado (tamanho 0): reconfigura quando ganha
  // tamanho real, mas só enquanto não há traço (para não apagar a assinatura)
  useEffect(() => {
    setup();
    const c = canvas.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (ink.current === 0) setup();
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, [setup]);

  const clear = useCallback(() => {
    setup();
    ink.current = 0;
    setHasInk(false);
    onChange?.(false);
  }, [onChange, setup]);

  useImperativeHandle(ref, () => ({
    clear,
    isEmpty: () => ink.current < 25,
    toPng: () => (ink.current < 25 ? null : (canvas.current?.toDataURL('image/png') ?? null)),
  }));

  const pos = (e: RPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="lg-sig">
      <canvas
        ref={canvas}
        className="lg-sig-canvas"
        role="img"
        aria-label={label}
        data-testid="signature-canvas"
        onPointerDown={(e) => {
          e.preventDefault();
          const c = e.currentTarget;
          if (ink.current === 0 && c.width !== Math.round(c.getBoundingClientRect().width * Math.min(2, window.devicePixelRatio || 1))) setup();
          c.setPointerCapture(e.pointerId);
          drawing.current = e.pointerId;
          last.current = pos(e);
        }}
        onPointerMove={(e) => {
          if (drawing.current !== e.pointerId || !last.current) return;
          const g = e.currentTarget.getContext('2d');
          const p = pos(e);
          if (g) {
            g.beginPath();
            g.moveTo(last.current.x, last.current.y);
            g.lineTo(p.x, p.y);
            g.stroke();
          }
          ink.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
          last.current = p;
          if (!hasInk && ink.current >= 25) {
            setHasInk(true);
            onChange?.(true);
          }
        }}
        onPointerUp={(e) => {
          if (drawing.current === e.pointerId) drawing.current = null;
          last.current = null;
        }}
        onPointerCancel={() => {
          drawing.current = null;
          last.current = null;
        }}
      />
      <div className="lg-sig-bar">
        <span className="lg-muted">{hasInk ? 'Assinatura registrada' : 'Assine com o dedo, caneta ou mouse'}</span>
        <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={clear}>
          Limpar e refazer
        </button>
      </div>
    </div>
  );
});
