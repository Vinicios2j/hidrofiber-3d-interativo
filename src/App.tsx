import { lazy, Suspense, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { DEFAULT_MODEL_ID, getModel } from './catalog/catalog.ts';
import type { QualityLevel } from './quality.ts';
import { initialState, spaReducer, waterStatus } from './state/spaState.ts';
import { CatalogDialog } from './ui/CatalogDialog.tsx';
import { ControlsPanel } from './ui/ControlsPanel.tsx';
import { formatMeters } from './ui/format.ts';
// o bundle 3D (three/R3F) é carregado sob demanda, depois do conteúdo da página
const SpaViewer = lazy(() => import('./ui/SpaViewer.tsx').then((m) => ({ default: m.SpaViewer })));
// seção de logística: carregada só quando o visitante se aproxima dela (não atrasa o 3D)
const LogisticsSection = lazy(() => import('./logistics/LogisticsSection.tsx'));

function LogisticsLazy() {
  const ref = useRef<HTMLElement>(null);
  const [show, setShow] = useState(() => typeof location !== 'undefined' && location.hash === '#logistica');
  // só começa a observar depois que o 3D terminou de carregar (modelo pronto), quando o visitante
  // rola a página, ou após 8 s — o pacote 3D e o GLB têm prioridade
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (show || armed) return;
    const arm = () => setArmed(true);
    const ready = () => !!document.querySelector('.viewer[data-model-source]:not([data-model-source="loading"])');
    if (ready()) return arm();
    const mo = new MutationObserver(() => ready() && arm());
    mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-model-source'], childList: true });
    const onScroll = () => window.scrollY > 40 && arm();
    window.addEventListener('scroll', onScroll, { passive: true });
    const t = window.setTimeout(arm, 8000);
    return () => {
      mo.disconnect();
      window.removeEventListener('scroll', onScroll);
      clearTimeout(t);
    };
  }, [show, armed]);
  useEffect(() => {
    if (show || !armed) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return setShow(true);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setShow(true), { rootMargin: '300px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [show, armed]);
  return (
    <section id="logistica" ref={ref} className="logistics-slot" aria-labelledby="logistica-title" data-loaded={show}>
      {show ? (
        <Suspense
          fallback={
            <div className="logistics-loading" role="status">
              <span className="spinner" aria-hidden="true" /> Carregando demonstração de logística…
            </div>
          }
        >
          <LogisticsSection />
        </Suspense>
      ) : (
        <h2 id="logistica-title" className="sr-only">
          Da venda à entrega, tudo conectado.
        </h2>
      )}
    </section>
  );
}

function ViewerPlaceholder() {
  return (
    <div className="viewer">
      <div className="viewer-canvas">
        <div className="viewer-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          Preparando visualizador 3D…
        </div>
      </div>
    </div>
  );
}

const NAV = ['Home', 'Banheiras', 'SPAs', 'Ofurôs', 'Quem somos'];

export default function App() {
  const [state, dispatch] = useReducer(spaReducer, undefined, () => initialState(DEFAULT_MODEL_ID, getModel(DEFAULT_MODEL_ID).seats.length));
  const config = getModel(state.modelId);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const viewerRef = useRef<HTMLDivElement>(null);
  const [qualityLevel, setQualityLevel] = useState<QualityLevel | null>(null);
  const onQualityResolved = useCallback((q: QualityLevel) => setQualityLevel(q), []);
  const status = waterStatus(state);

  // animação do nível da água (encher/esvaziar progressivo)
  useEffect(() => {
    if (state.waterMode === 'idle') return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      dispatch({ type: 'water/tick', dt: Math.min(0.1, (now - last) / 1000) });
      last = now;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [state.waterMode]);

  const focusViewer = () => {
    viewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    viewerRef.current?.querySelector<HTMLElement>('.viewer-canvas')?.focus({ preventScroll: true });
  };

  const { length, width, height } = config.dimensions;

  return (
    <>
      <a className="skip-link" href="#configurador">
        Ir para o configurador 3D
      </a>
      <header className="site-header">
        <div className="container header-inner">
          <div className="brand" aria-label="Hidro Fiber do Brasil — demonstração">
            <span className="brand-mark">HIDRO FIBER</span>
            <span className="brand-sub">do Brasil</span>
          </div>
          <nav aria-label="Navegação ilustrativa do protótipo" className="nav">
            <ul>
              {NAV.map((n, i) => (
                <li key={n}>
                  <span className={`nav-item${i === 2 ? ' is-active' : ''}`} title="Navegação ilustrativa (protótipo)">
                    {n}
                  </span>
                </li>
              ))}
            </ul>
          </nav>
          <div className="header-actions">
            <button type="button" className="btn btn--outline-light" onClick={() => setCatalogOpen(true)} aria-haspopup="dialog">
              Ver modelos
            </button>
            <button type="button" className="btn btn--green" onClick={focusViewer}>
              Explorar em 3D
            </button>
          </div>
        </div>
      </header>

      <main className="hero" id="conteudo">
        <div className="container hero-grid">
          <section className="hero-copy" aria-labelledby="hero-title">
            <p className="kicker">Hidro Fiber • Experiência 3D interativa</p>
            <h1 id="hero-title">
              Conheça agora nosso <em>{config.name}</em>
            </h1>
            <p className="lead">
              Gire o modelo em 360°, aproxime os detalhes, encha a banheira e simule a ocupação dos assentos — tudo direto no navegador.
            </p>
            <dl className="specs" aria-label="Medidas externas e capacidade informadas">
              <div>
                <dt>Comprimento</dt>
                <dd>{formatMeters(length)}</dd>
              </div>
              <div>
                <dt>Largura</dt>
                <dd>{formatMeters(width)}</dd>
              </div>
              <div>
                <dt>Altura</dt>
                <dd>{formatMeters(height)}</dd>
              </div>
              <div>
                <dt>Capacidade informada</dt>
                <dd>{config.informedCapacity} pessoas</dd>
              </div>
            </dl>
            <div className="hero-ctas">
              <button type="button" className="btn btn--green btn--lg" onClick={focusViewer}>
                Explorar em 3D
              </button>
              <button type="button" className="btn btn--outline-light btn--lg" onClick={() => setCatalogOpen(true)} aria-haspopup="dialog">
                Trocar modelo
              </button>
            </div>
            <div className="howto" aria-label="Como usar">
              <p>
                <strong>Mouse:</strong> arraste para girar · roda para zoom
              </p>
              <p>
                <strong>Toque:</strong> um dedo gira · pinça aproxima
              </p>
              <p>
                <strong>Teclado:</strong> setas giram · +/− zoom · R recentraliza · F tela cheia
              </p>
            </div>
          </section>

          <section className="hero-visual" id="configurador" aria-label="Configurador 3D" ref={viewerRef}>
            <div className="visual-card">
              <Suspense fallback={<ViewerPlaceholder />}>
                <SpaViewer
                  config={config}
                  waterPct={state.waterPct}
                  waterStatus={status}
                  inflow={state.waterMode === 'filling'}
                  massage={state.massage}
                  occupants={state.occupants}
                  overflowLimited={state.overflowLimited}
                  qualityPref={state.quality}
                  onQualityResolved={onQualityResolved}
                />
              </Suspense>
            </div>
            <ControlsPanel state={state} dispatch={dispatch} qualityLevel={qualityLevel} onOpenCatalog={() => setCatalogOpen(true)} />
            <p className="disclaimer" role="note">
              Simulação ilustrativa. Geometria interna e acomodação sujeitas à validação do fabricante.
            </p>
          </section>
        </div>
      </main>

      <LogisticsLazy />

      <footer className="site-footer">
        <div className="container footer-inner">
          <p className="demo-tag">Demonstração independente — tecnologia CAVAX</p>
          <p>
            Protótipo para apresentação privada. Não é o site oficial da Hidro Fiber do Brasil. Medidas externas e capacidade conforme a{' '}
            <a href={config.source.url} target="_blank" rel="noopener noreferrer">
              página pública do produto
            </a>{' '}
            (consultada em {config.source.checkedAt.split('-').reverse().join('/')}). Modelo 3D é uma reconstrução visual aproximada; o percentual de água indica nível visual,
            não volume.
          </p>
        </div>
      </footer>

      <CatalogDialog
        open={catalogOpen}
        currentId={state.modelId}
        onClose={() => setCatalogOpen(false)}
        onSelect={(id) => {
          if (id !== state.modelId) dispatch({ type: 'model/select', id, maxOccupants: getModel(id).seats.length });
          setCatalogOpen(false);
        }}
      />
    </>
  );
}
