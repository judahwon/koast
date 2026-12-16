import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { MultiLineString, Polygon } from 'ol/geom';
import { Fill, Stroke, Style } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { boundingExtent } from 'ol/extent';
import { fromLonLat } from 'ol/proj';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { bindShiftWheelZoom, MapControls } from './mapZoom';

interface Props {
  base: string;
}

type LonLat = [number, number];
type Field = 'hs' | 'ws' | 'sst';
type Alert = 0 | 1 | 2;
type Rgb = [number, number, number];

interface Sample {
  hs: number;
  ws: number;
  u: number;
  v: number;
  sst: number;
}

const CELL = 0.5;
const STEPS = 25;
const STEP_HOURS = 3;
// 발표 시각 2026-12-10 09시(KST)를 UTC 필드에 그대로 담아 시간대와 무관하게 표기한다.
const ISSUED = Date.UTC(2026, 11, 10, 9);
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const COMPASS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];

const ELEMENTS: Record<Field, { label: string; unit: string; bounds: number[]; stops: string[]; digits: number }> = {
  // WMO 해상 상태 등급 경계(0.1·0.5·1.25·2.5·4·6·9·14m)를 그대로 단계로 쓴다.
  hs: { label: '유의파고', unit: 'm', bounds: [0, 0.1, 0.5, 1.25, 2.5, 4, 6, 9, 14], stops: ['--color-brand-primary', '--color-brand-primary-light', '--bg-warning-bold', '--bg-danger-bold'], digits: 1 },
  ws: { label: '풍속', unit: 'm/s', bounds: [0, 4, 7, 10, 14, 17, 21, 25, 33], stops: ['--color-brand-primary-light', '--chart-risk-1', '--chart-risk-3', '--chart-risk-4'], digits: 1 },
  sst: { label: '수온', unit: '℃', bounds: [6, 8, 10, 12, 14, 16, 18, 20, 24], stops: ['--color-brand-primary', '--chart-rfmo-iotc', '--chart-risk-1', '--chart-risk-2'], digits: 1 },
};

const ALERTS: { label: string; short: string }[] = [
  { label: '특보 없음', short: '없음' },
  { label: '풍랑주의보', short: '주의보' },
  { label: '풍랑경보', short: '경보' },
];

const alertOf = (s: Sample): Alert => (s.hs >= 5 || s.ws >= 21 ? 2 : s.hs >= 3 || s.ws >= 14 ? 1 : 0);
const classOf = (bounds: number[], value: number) => Math.max(0, Math.min(bounds.length - 2, bounds.findLastIndex((b) => value >= b)));

const noise = (lon: number, lat: number) => {
  const x = Math.sin((lon * 12.9898) + (lat * 78.233)) * 43758.5453;
  return x - Math.floor(x);
};

// 서해에서 생긴 저기압이 72시간 동안 남해안을 스치며 동해로 빠져나가는 가상 시나리오.
const lowAt = (h: number) => {
  const f = h / 72;
  return { at: [122 + (9.5 * f), 34.6 + (3.4 * f) - (0.6 * Math.sin(Math.PI * f))] as LonLat, power: 0.55 + (0.6 * Math.sin(Math.PI * Math.min(1, f * 1.15))) };
};

const sampleAt = ([lon0, lat0]: LonLat, h: number): Sample => {
  const lon = lon0 + (CELL / 2);
  const lat = lat0 + (CELL / 2);
  const low = lowAt(h);
  const dx = (lon - low.at[0]) * Math.cos((lat * Math.PI) / 180);
  const dy = lat - low.at[1];
  const r = Math.max(0.05, Math.hypot(dx, dy));
  const radius = 1.2;
  const swirl = 16 * low.power * (r / radius) * Math.exp(1 - (r / radius));
  // 북반구 저기압은 반시계로 돌며 중심으로 조금씩 빨려 든다. 겨울 북서 계절풍을 바탕에 깐다.
  const u = (4.2 + (swirl * ((-dy / r) - (0.3 * dx / r)))) + ((noise(lon, lat) - 0.5) * 1.2);
  const v = (-4.2 + (swirl * ((dx / r) - (0.3 * dy / r)))) + ((noise(lat, lon) - 0.5) * 1.2);
  const ws = Math.hypot(u, v);
  const shallow = lon < 126 ? 0.78 : 1;
  const hs = Math.max(0.05, ((0.3 + (0.012 * ws * ws)) * shallow) + ((noise(lon + h, lat) - 0.5) * 0.25));
  const kuroshio = 3.2 * Math.exp(-(((lon - 127.2) - ((lat - 32) * 0.75)) ** 2) / 1.4);
  const yellowSea = lon < 125.5 && lat > 34 ? 2.4 : 0;
  const sst = 21.5 - ((lat - 32) * 1.45) + kuroshio - yellowSea - (0.01 * h) - (0.4 * Math.max(0, swirl / 16));
  return { hs, ws, u, v, sst };
};

const cellNo = ([lon, lat]: LonLat) => (Math.round((39.5 - lat) / CELL) * 24) + Math.round((lon - 121) / CELL) + 101;

const timeLabel = (step: number) => {
  const d = new Date(ISSUED + (step * STEP_HOURS * 3600000));
  return `${ d.getUTCMonth() + 1 }.${ String(d.getUTCDate()).padStart(2, '0') } (${ WEEKDAYS[d.getUTCDay()] }) ${ String(d.getUTCHours()).padStart(2, '0') }시`;
};

const windFrom = (u: number, v: number) => COMPASS[Math.round((((Math.atan2(-u, -v) * 180) / Math.PI) + 360) % 360 / 22.5) % 16];

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Tailwind v4 토큰은 oklch 라 단계 색을 보간하려고 캔버스에 칠해 sRGB 값을 읽는다.
const rgbOf = (name: string): Rgb => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ctx) return [128, 128, 128];
  ctx.fillStyle = cssVar(name);
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
};

const rampOf = (stops: string[], n: number): Rgb[] => {
  const colors = stops.map(rgbOf);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (colors.length - 1);
    const k = Math.min(colors.length - 2, Math.floor(t));
    const f = t - k;
    return colors[k].map((c, j) => Math.round(c + ((colors[k + 1][j] - c) * f))) as Rgb;
  });
};

const fmt = (value: number, el: Field) => `${ value.toFixed(ELEMENTS[el].digits) }${ ELEMENTS[el].unit }`;

function WaveChart({ series, step }: { series: number[]; step: number }) {
  const w = 280;
  const h = 112;
  const pad = { l: 24, r: 6, t: 8, b: 18 };
  const top = Math.max(6, Math.ceil(Math.max(...series)));
  const x = (i: number) => pad.l + ((i / (STEPS - 1)) * (w - pad.l - pad.r));
  const y = (v: number) => pad.t + ((1 - (v / top)) * (h - pad.t - pad.b));
  const path = series.map((v, i) => `${ i === 0 ? 'M' : 'L' }${ x(i).toFixed(1) },${ y(v).toFixed(1) }`).join(' ');

  return (
    <svg viewBox={`0 0 ${ w } ${ h }`} className={'w-full'} role={'img'} aria-label={`72시간 유의파고 변화. 최대 ${ Math.max(...series).toFixed(1) }m, 현재 ${ series[step].toFixed(1) }m`}>
      {[0, Math.round(top / 2), top].map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className={'stroke-line-on-inverse'} strokeWidth={0.5} />
          <text x={pad.l - 4} y={y(v) + 3} textAnchor={'end'} className={'fill-content-on-inverse-tertiary text-[9px]'}>{v}</text>
        </g>
      ))}
      <line x1={pad.l} x2={w - pad.r} y1={y(3)} y2={y(3)} className={'stroke-line-warning'} strokeWidth={1} strokeDasharray={'3 3'} />
      <line x1={pad.l} x2={w - pad.r} y1={y(5)} y2={y(5)} className={'stroke-line-danger'} strokeWidth={1} strokeDasharray={'3 3'} />
      {[0, 8, 16, 24].map((i) => <text key={i} x={x(i)} y={h - 4} textAnchor={'middle'} className={'fill-content-on-inverse-tertiary text-[9px]'}>{`+${ i * STEP_HOURS }h`}</text>)}
      <line x1={x(step)} x2={x(step)} y1={pad.t} y2={h - pad.b} className={'stroke-content-on-inverse-tertiary'} strokeWidth={1} />
      <path d={path} fill={'none'} className={'stroke-content-on-inverse'} strokeWidth={1.75} strokeLinejoin={'round'} />
      <circle cx={x(step)} cy={y(series[step])} r={3.5} className={'fill-content-on-inverse stroke-surface-inverse-bolder'} strokeWidth={1.5} />
    </svg>
  );
}

export default function MmisDemo({ base }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const sourcesRef = useRef<{ cells: VectorSource; arrows: VectorSource } | null>(null);
  const [cells, setCells] = useState<LonLat[]>([]);
  const [element, setElement] = useState<Field>('hs');
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(-1);
  const [palettes, setPalettes] = useState<Record<Field, Rgb[]> | null>(null);
  const [ready, setReady] = useState(false);

  const fields = useMemo(() => Array.from({ length: STEPS }, (_, s) => cells.map((c) => sampleAt(c, s * STEP_HOURS))), [cells]);
  const now = useMemo(() => fields[step] ?? [], [fields, step]);
  const alerts = useMemo(() => now.map(alertOf), [now]);
  const counts = useMemo(() => [1, 2].map((a) => alerts.filter((x) => x === a).length), [alerts]);
  const selectedCell = cells[selectedIdx];
  const selected = now[selectedIdx];

  useEffect(() => {
    let alive = true;
    fetch(`${ base }/demo/mmis/sea-cells.json`)
      .then((res) => res.json() as Promise<LonLat[]>)
      .then((data) => {
        if (!alive) return;
        setPalettes({ hs: rampOf(ELEMENTS.hs.stops, 8), ws: rampOf(ELEMENTS.ws.stops, 8), sst: rampOf(ELEMENTS.sst.stops, 8) });
        setCells(data);
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
        const south = data.findIndex(([lon, lat]) => lon === 128 && lat === 34);
        setSelectedIdx(south >= 0 ? south : 0);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [base]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setStep((s) => (s + 1) % STEPS), 800);
    return () => window.clearInterval(timer);
  }, [playing]);

  const fitAll = useCallback((duration = 0) => {
    mapRef.current?.getView().fit(boundingExtent([fromLonLat([121, 32]), fromLonLat([132, 40])]), { padding: [24, 24, 24, 24], duration });
  }, []);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const cellSource = new VectorSource();
    const arrows = new VectorSource();
    const cellLayer = new VectorLayer({ source: cellSource });
    const map = new OlMap({
      target,
      layers: [
        cellLayer,
        new VectorLayer({ source: arrows }),
        new VectorLayer({
          source: new VectorSource({ url: `${ base }/demo/common/coastline.json`, format: new GeoJSON({ featureProjection: 'EPSG:3857' }) }),
          style: new Style({ stroke: new Stroke({ color: cssVar('--content-on-inverse-tertiary'), width: 1 }) }),
        }),
      ],
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: fromLonLat([126.5, 36]), zoom: 6, minZoom: 5, maxZoom: 9 }),
    });
    map.on('click', (e) => {
      const hit = map.forEachFeatureAtPixel(e.pixel, (f) => f.get('idx') as number | undefined, { layerFilter: (l) => l === cellLayer });
      if (hit !== undefined) setSelectedIdx(hit);
    });
    map.on('pointermove', (e) => {
      target.style.cursor = map.hasFeatureAtPixel(e.pixel, { layerFilter: (l) => l === cellLayer }) ? 'pointer' : '';
    });
    mapRef.current = map;
    sourcesRef.current = { cells: cellSource, arrows };
    const unbindZoom = bindShiftWheelZoom(map);
    map.getView().fit(boundingExtent([fromLonLat([121, 32]), fromLonLat([132, 40])]), { padding: [24, 24, 24, 24] });
    setReady(true);
    return () => {
      unbindZoom();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      sourcesRef.current = null;
    };
  }, [base]);

  useEffect(() => {
    const sources = sourcesRef.current;
    if (!ready || !sources || !cells.length) return;
    sources.cells.clear();
    sources.cells.addFeatures(cells.map(([lon, lat], idx) => new Feature({
      geometry: new Polygon([[[lon, lat], [lon + CELL, lat], [lon + CELL, lat + CELL], [lon, lat + CELL], [lon, lat]].map((p) => fromLonLat(p))]),
      idx,
    })));
  }, [ready, cells]);

  useEffect(() => {
    const sources = sourcesRef.current;
    if (!ready || !sources || !palettes || !now.length) return;
    const { bounds } = ELEMENTS[element];
    const fills = palettes[element].map(([r, g, b]) => new Style({ fill: new Fill({ color: [r, g, b, 0.82] }), stroke: new Stroke({ color: [r, g, b, 0.95], width: 0.5 }) }));
    const warn = new Style({ stroke: new Stroke({ color: cssVar('--border-warning'), width: 1.5, lineDash: [4, 3] }), zIndex: 1 });
    const danger = new Style({ stroke: new Stroke({ color: cssVar('--border-danger'), width: 2.5 }), zIndex: 2 });
    const pick = [
      new Style({ stroke: new Stroke({ color: cssVar('--bg-inverse-bolder'), width: 5 }), zIndex: 3 }),
      new Style({ stroke: new Stroke({ color: cssVar('--content-on-inverse'), width: 2.5 }), zIndex: 4 }),
    ];
    sources.cells.getFeatures().forEach((f) => {
      const idx = f.get('idx') as number;
      const s = now[idx];
      const value = element === 'hs' ? s.hs : element === 'ws' ? s.ws : s.sst;
      f.setStyle([fills[classOf(bounds, value)], ...(alerts[idx] === 2 ? [danger] : alerts[idx] === 1 ? [warn] : []), ...(idx === selectedIdx ? pick : [])]);
    });

    sources.arrows.clear();
    if (element !== 'ws') return;
    const arrowStyle = new Style({ stroke: new Stroke({ color: cssVar('--bg-inverse-bolder'), width: 1.25, lineCap: 'round' }) });
    sources.arrows.addFeatures(cells.flatMap(([lon, lat], idx) => {
      if ((Math.round(lon / CELL) + Math.round(lat / CELL)) % 2) return [];
      const { u, v, ws } = now[idx];
      const len = 0.1 + Math.min(0.12, ws * 0.006);
      const cx = lon + (CELL / 2);
      const cy = lat + (CELL / 2);
      const ex = u / ws;
      const ey = v / ws;
      const tip: LonLat = [cx + (ex * len), cy + (ey * len)];
      const head = (side: number): LonLat => [tip[0] - (0.08 * ((ex * 0.85) - (side * ey * 0.5))), tip[1] - (0.08 * ((ey * 0.85) + (side * ex * 0.5)))];
      const f = new Feature(new MultiLineString([[[cx - (ex * len), cy - (ey * len)], tip], [head(1), tip, head(-1)]].map((line) => line.map((p) => fromLonLat(p)))));
      f.setStyle(arrowStyle);
      return [f];
    }));
  }, [ready, cells, now, alerts, element, selectedIdx, palettes]);

  const go = (delta: number) => {
    setPlaying(false);
    setStep((s) => (s + delta + STEPS) % STEPS);
  };

  const segment = (active: boolean) => `h-8 rounded-md px-3 transition-colors ${ active ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`;
  const iconButton = 'inline-flex size-8 items-center justify-center rounded-md border border-line-on-inverse text-content-on-inverse transition-colors hover:bg-surface-inverse-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring';
  const { bounds, unit, label } = ELEMENTS[element];
  const series = fields.map((f) => f[selectedIdx]?.hs ?? 0);
  const alert = selected ? alertOf(selected) : 0;

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex flex-wrap items-center gap-3 border-b border-line-on-inverse px-4 py-3'}>
        <p className={'text-sm font-semibold'}>{'해구별 해양기상정보 (가상)'}</p>
        <div className={'flex rounded-lg border border-line-on-inverse p-0.5 text-xs font-medium'} role={'group'} aria-label={'표시 요소'}>
          {(Object.keys(ELEMENTS) as Field[]).map((el) => (
            <button key={el} type={'button'} aria-pressed={element === el} onClick={() => setElement(el)} className={segment(element === el)}>{ELEMENTS[el].label}</button>
          ))}
        </div>
        <ul className={'ml-auto flex flex-wrap gap-3 text-xs text-content-on-inverse-secondary tabular-nums'} aria-label={'현재 시각 특보 해구 수'}>
          <li className={'flex items-center gap-1.5'}>
            <span className={'size-2.5 rounded-sm border border-dashed border-line-warning'} aria-hidden={true} />
            {`풍랑주의보 ${ counts[0] }`}
          </li>
          <li className={'flex items-center gap-1.5'}>
            <span className={'size-2.5 rounded-sm border-2 border-line-danger'} aria-hidden={true} />
            {`풍랑경보 ${ counts[1] }`}
          </li>
        </ul>
      </div>

      <div className={'grid lg:grid-cols-[1fr_21rem]'}>
        <div className={'relative h-104 lg:h-140'}>
          <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={'0.5도 해구 격자 해양기상 지도. 해구를 누르면 오른쪽에 상세 값이 나옵니다.'} />
          <p className={'absolute top-3 left-3 rounded-md bg-surface-inverse-bold/85 px-2.5 py-1.5 text-xs font-semibold tabular-nums backdrop-blur-sm'} aria-live={'polite'}>{`${ timeLabel(step) } · +${ step * STEP_HOURS }h`}</p>
          {palettes && (
            <div className={'absolute bottom-3 left-3 rounded-lg border border-line-on-inverse bg-surface-inverse-bold/85 px-3 py-2 text-[10px] backdrop-blur-sm'}>
              <p className={'mb-1.5 text-xs font-semibold'}>{`${ label } (${ unit })`}</p>
              <div className={'flex'} aria-hidden={true}>
                {palettes[element].map(([r, g, b], i) => <span key={i} className={'h-2.5 w-7 first:rounded-l-sm last:rounded-r-sm'} style={{ backgroundColor: `rgb(${ r } ${ g } ${ b })` }} />)}
              </div>
              <div className={'flex text-content-on-inverse-secondary tabular-nums'}>
                {bounds.slice(0, -1).map((b) => <span key={b} className={'w-7 -translate-x-1'}>{b}</span>)}
              </div>
              <p className={'sr-only'}>{`단계 경계 ${ bounds.join(', ') }${ unit }`}</p>
            </div>
          )}
          <MapControls mapRef={mapRef} onReset={() => fitAll(400)} className={'absolute right-3 bottom-3'} />
        </div>

        <aside className={'border-t border-line-on-inverse lg:border-t-0 lg:border-l'}>
          {selected && selectedCell ? (
            <div className={'space-y-4 p-5 text-sm'} aria-live={'polite'}>
              <div className={'flex items-start justify-between gap-3'}>
                <div>
                  <p className={'text-base font-semibold'}>{`해구 ${ cellNo(selectedCell) }`}</p>
                  <p className={'mt-0.5 text-xs text-content-on-inverse-tertiary tabular-nums'}>{`${ selectedCell[1].toFixed(1) }–${ (selectedCell[1] + CELL).toFixed(1) }°N · ${ selectedCell[0].toFixed(1) }–${ (selectedCell[0] + CELL).toFixed(1) }°E`}</p>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${ alert === 2 ? 'border-line-danger text-content-on-inverse' : alert === 1 ? 'border-dashed border-line-warning text-content-on-inverse' : 'border-line-on-inverse text-content-on-inverse-secondary' }`}>{ALERTS[alert].label}</span>
              </div>
              <dl className={'grid grid-cols-[5rem_1fr] gap-y-1.5 text-xs'}>
                <dt className={'text-content-on-inverse-tertiary'}>{'유의파고'}</dt>
                <dd className={'tabular-nums'}>{fmt(selected.hs, 'hs')}</dd>
                <dt className={'text-content-on-inverse-tertiary'}>{'풍속·풍향'}</dt>
                <dd className={'tabular-nums'}>{`${ fmt(selected.ws, 'ws') } · ${ windFrom(selected.u, selected.v) }풍`}</dd>
                <dt className={'text-content-on-inverse-tertiary'}>{'수온'}</dt>
                <dd className={'tabular-nums'}>{fmt(selected.sst, 'sst')}</dd>
                <dt className={'text-content-on-inverse-tertiary'}>{'예보 시각'}</dt>
                <dd className={'tabular-nums'}>{timeLabel(step)}</dd>
              </dl>
              <div className={'border-t border-line-on-inverse pt-3'}>
                <p className={'mb-1 text-xs text-content-on-inverse-tertiary'}>{'유의파고 72시간 (점선: 주의보 3m · 경보 5m)'}</p>
                <WaveChart series={series} step={step} />
              </div>
              <p className={'text-xs text-content-on-inverse-tertiary'}>{'특보 기준: 유의파고 3m 또는 풍속 14m/s 이상 주의보, 5m 또는 21m/s 이상 경보'}</p>
            </div>
          ) : (
            <p className={'p-5 text-sm text-content-on-inverse-tertiary'}>{'해구 격자를 불러오는 중입니다.'}</p>
          )}
        </aside>
      </div>

      <div className={'flex flex-wrap items-center gap-3 border-t border-line-on-inverse p-3'}>
        <div className={'flex gap-1.5'}>
          <button type={'button'} onClick={() => go(-1)} className={iconButton} aria-label={'이전 시각'} title={'이전 시각'}>
            <ChevronLeft className={'size-4'} aria-hidden={true} />
          </button>
          <button type={'button'} onClick={() => setPlaying(!playing)} className={iconButton} aria-label={playing ? '일시 정지' : '재생'} aria-pressed={playing} title={playing ? '일시 정지' : '재생'}>
            {playing ? <Pause className={'size-4'} aria-hidden={true} /> : <Play className={'size-4'} aria-hidden={true} />}
          </button>
          <button type={'button'} onClick={() => go(1)} className={iconButton} aria-label={'다음 시각'} title={'다음 시각'}>
            <ChevronRight className={'size-4'} aria-hidden={true} />
          </button>
        </div>
        <ol className={'flex min-w-60 flex-1 gap-0.5'} aria-label={'예보 시각 선택'}>
          {Array.from({ length: STEPS }, (_, i) => (
            <li key={i} className={'flex-1'}>
              <button type={'button'} onClick={() => { setPlaying(false); setStep(i); }} aria-label={`${ timeLabel(i) } (+${ i * STEP_HOURS }h)`} aria-current={i === step ? 'step' : undefined} className={`block h-6 w-full rounded-sm transition-colors ${ i === step ? 'bg-content-on-inverse' : i < step ? 'bg-content-on-inverse-tertiary hover:bg-content-on-inverse-secondary' : 'bg-surface-inverse-bold hover:bg-content-on-inverse-tertiary' }`} />
            </li>
          ))}
        </ol>
        <p className={'w-32 text-right text-xs text-content-on-inverse-secondary tabular-nums'}>{`+${ step * STEP_HOURS }h / 72h`}</p>
      </div>
    </div>
  );
}
