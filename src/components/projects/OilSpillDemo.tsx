import { useEffect, useMemo, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { MultiPoint, Point, Polygon } from 'ol/geom';
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { boundingExtent } from 'ol/extent';
import { fromLonLat } from 'ol/proj';
import { bindShiftWheelZoom, MapControls } from './mapZoom';

interface Props {
  base: string;
}

type OilId = 'Brent' | 'ArabianL' | 'BunkerC' | 'BunkerA' | 'Diesel' | 'IFO180';
type Phase = 'idle' | 'running' | 'done';

interface Oil {
  id: OilId;
  label: string;
  group: '경질' | '중질' | '고점도';
  token: string;
  evapMax: number;
  evapRate: number;
}

interface Stat {
  sea: number;
  beached: number;
  weathered: number;
  areaKm2: number;
}

interface Sim {
  oil: Oil;
  volume: number;
  pos: Float64Array[];
  state: Uint8Array[];
  stats: Stat[];
  firstBeach: number | null;
}

const OILS: Oil[] = [
  { id: 'Brent', label: 'Brent', group: '경질', token: '--chart-mild', evapMax: 0.42, evapRate: 0.14 },
  { id: 'ArabianL', label: 'Arabian Light', group: '중질', token: '--chart-risk-2', evapMax: 0.35, evapRate: 0.11 },
  { id: 'BunkerC', label: 'Bunker C', group: '고점도', token: '--content-on-inverse-secondary', evapMax: 0.08, evapRate: 0.04 },
  { id: 'BunkerA', label: 'Bunker A', group: '중질', token: '--chart-risk-2', evapMax: 0.3, evapRate: 0.09 },
  { id: 'Diesel', label: 'Diesel', group: '경질', token: '--chart-mild', evapMax: 0.65, evapRate: 0.2 },
  { id: 'IFO180', label: 'IFO 180', group: '고점도', token: '--content-on-inverse-secondary', evapMax: 0.14, evapRate: 0.05 },
];

const VOLUMES = [10, 30, 100];
const ORIGIN: [number, number] = [128.35, 34.42];
const PARTICLES = 1200;
const MAX_H = 48;
const STEP_H = 3;
const CELL = 0.25;
const AREA_GRID = 0.01;
const KM_X = 111.32 * Math.cos((34.5 * Math.PI) / 180);
const KM_Y = 110.57;
const AREA_CELL_KM2 = AREA_GRID * KM_X * AREA_GRID * KM_Y;
const VIEW_EXTENT = boundingExtent([fromLonLat([127.95, 34.15]), fromLonLat([129.35, 35.05])]);
// 가상 사고 시각. UTC 필드를 KST 로 그대로 읽는다.
const T0 = Date.UTC(2026, 9, 27, 9);

const STAGES = [
  { label: '사고정보 접수', until: 20 },
  { label: '확산 계산', until: 80 },
  { label: '결과 후처리', until: 100 },
];

const SEA = 0;
const BEACHED = 1;
const WEATHERED = 2;

const mulberry32 = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const cellKey = (lon: number, lat: number) => `${ Math.floor(lon / CELL) },${ Math.floor(lat / CELL) }`;

const formatKst = (h: number) => {
  const d = new Date(T0 + (h * 3600_000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ pad(d.getUTCMonth() + 1) }.${ pad(d.getUTCDate()) } ${ pad(d.getUTCHours()) }:00`;
};

// 균일 표류(바람 3% + 해류)에 반일주조 회전과 약한 소용돌이, 무작위 확산을 더한 단순 모형이다.
const simulate = (oil: Oil, volume: number, sea: Set<string>): Sim => {
  const rand = mulberry32((volume * 131) + oil.id.length);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const r0 = 0.4 * Math.cbrt(volume);
  const lon = new Float64Array(PARTICLES);
  const lat = new Float64Array(PARTICLES);
  const state = new Uint8Array(PARTICLES);
  const threshold = Float64Array.from({ length: PARTICLES }, () => rand());
  for (let i = 0; i < PARTICLES; i += 1) {
    lon[i] = ORIGIN[0] + ((gauss() * r0) / KM_X);
    lat[i] = ORIGIN[1] + ((gauss() * r0) / KM_Y);
  }
  const pos: Float64Array[] = [];
  const states: Uint8Array[] = [];
  const stats: Stat[] = [];
  let firstBeach: number | null = null;
  const snapshot = (h: number) => {
    const frame = new Float64Array(PARTICLES * 2);
    const cells = new Set<number>();
    const count = [0, 0, 0];
    for (let i = 0; i < PARTICLES; i += 1) {
      frame[i * 2] = lon[i];
      frame[(i * 2) + 1] = lat[i];
      count[state[i]] += 1;
      if (state[i] === SEA) cells.add((Math.floor(lon[i] / AREA_GRID) * 100000) + Math.floor(lat[i] / AREA_GRID));
    }
    if (firstBeach === null && count[BEACHED] > 0) firstBeach = h;
    pos.push(frame);
    states.push(state.slice());
    stats.push({ sea: count[SEA], beached: count[BEACHED], weathered: count[WEATHERED], areaKm2: cells.size * AREA_CELL_KM2 });
  };
  snapshot(0);
  const dt = 0.5;
  const sigma = Math.sqrt(2 * 1.5 * dt);
  for (let h = 1; h <= MAX_H; h += 1) {
    for (let s = 0; s < 2; s += 1) {
      const t = h - 1 + (s * dt);
      const tide = (2 * Math.PI * t) / 12.4;
      for (let i = 0; i < PARTICLES; i += 1) {
        if (state[i] !== SEA) continue;
        const u = 0.85 + (0.45 * Math.cos(tide)) + (0.25 * Math.sin((lat[i] - ORIGIN[1]) * 18));
        const v = 0.5 + (0.45 * Math.sin(tide)) + (0.25 * Math.cos((lon[i] - ORIGIN[0]) * 14));
        const nx = lon[i] + (((u * dt) + (gauss() * sigma)) / KM_X);
        const ny = lat[i] + (((v * dt) + (gauss() * sigma)) / KM_Y);
        // 육지 칸에 들어가려는 입자는 직전 해상 위치에 멈춰 연안에 붙은 것으로 본다.
        if (sea.has(cellKey(nx, ny))) {
          lon[i] = nx;
          lat[i] = ny;
        } else {
          state[i] = BEACHED;
        }
      }
    }
    const evaporated = oil.evapMax * (1 - Math.exp(-oil.evapRate * h));
    for (let i = 0; i < PARTICLES; i += 1) {
      if (state[i] === SEA && threshold[i] < evaporated) state[i] = WEATHERED;
    }
    snapshot(h);
  }
  return { oil, volume, pos, state: states, stats, firstBeach };
};

const hullOf = (points: number[][]) => {
  if (points.length < 3) return null;
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => ((a[0] - o[0]) * (b[1] - o[1])) - ((a[1] - o[1]) * (b[0] - o[0]));
  const lower: number[][] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: number[][] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const ring = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  return ring.length >= 3 ? new Polygon([[...ring, ring[0]]]) : null;
};

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Tailwind v4 토큰은 oklch 라 반투명 rgba 를 만들려고 캔버스에 칠해 sRGB 값을 읽는다.
const rgbOf = (name: string): [number, number, number] => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ctx) return [128, 128, 128];
  ctx.fillStyle = cssVar(name);
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
};

const pct = (n: number) => `${ ((n / PARTICLES) * 100).toFixed(1) }%`;
const kl = (n: number, volume: number) => `${ ((n / PARTICLES) * volume).toFixed(1) }KL`;

function BalanceChart({ sim, hour }: { sim: Sim; hour: number }) {
  const w = 288;
  const h = 88;
  const x = (i: number) => (i / MAX_H) * w;
  const y = (n: number) => h - ((n / PARTICLES) * h);
  const band = (lowOf: (s: Stat) => number, highOf: (s: Stat) => number) => {
    const top = sim.stats.map((s, i) => `${ x(i) },${ y(highOf(s)) }`);
    const bottom = sim.stats.map((s, i) => `${ x(i) },${ y(lowOf(s)) }`).reverse();
    return [...top, ...bottom].join(' ');
  };
  return (
    <svg viewBox={`0 0 ${ w } ${ h }`} preserveAspectRatio={'none'} className={'h-22 w-full'} role={'img'} aria-label={'시간에 따른 물질수지 누적 그래프. 아래부터 해상잔존, 연안부착, 풍화 비율입니다.'}>
      <polygon points={band(() => 0, (s) => s.sea)} style={{ fill: `var(${ sim.oil.token })` }} fillOpacity={0.85} />
      <polygon points={band((s) => s.sea, (s) => s.sea + s.beached)} style={{ fill: 'var(--chart-risk-3)' }} fillOpacity={0.85} />
      <polygon points={band((s) => s.sea + s.beached, () => PARTICLES)} style={{ fill: `var(${ sim.oil.token })` }} fillOpacity={0.2} />
      <line x1={x(hour)} x2={x(hour)} y1={0} y2={h} style={{ stroke: 'var(--content-on-inverse)' }} strokeWidth={1.5} vectorEffect={'non-scaling-stroke'} />
    </svg>
  );
}

export default function OilSpillDemo({ base }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const layerRef = useRef<{ source: VectorSource; hulls: Feature[]; weathered: Feature; sea: Feature; beached: Feature } | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const [seaCells, setSeaCells] = useState<Set<string> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [oilId, setOilId] = useState<OilId>('BunkerC');
  const [volume, setVolume] = useState(30);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [sim, setSim] = useState<Sim | null>(null);
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);

  const oil = OILS.find((o) => o.id === oilId) ?? OILS[0];
  const shown = sim ?? { oil, volume };
  const stat = sim?.stats[hour];

  useEffect(() => {
    let alive = true;
    fetch(`${ base }/demo/odt/sea-cells.json`)
      .then((r) => (r.ok ? r.json() as Promise<[number, number][]> : Promise.reject(new Error(String(r.status)))))
      .then((cells) => {
        if (alive) setSeaCells(new Set(cells.map(([lon, lat]) => cellKey(lon + (CELL / 2), lat + (CELL / 2)))));
      })
      .catch(() => {
        if (alive) setLoadError(true);
      });
    return () => {
      alive = false;
    };
  }, [base]);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const white = cssVar('--content-on-inverse');
    const ink = cssVar('--bg-inverse-bolder');
    const source = new VectorSource();
    const origin = new Feature(new Point(fromLonLat(ORIGIN)));
    origin.setStyle(new Style({
      image: new CircleStyle({ radius: 5, fill: new Fill({ color: cssVar('--bg-danger-bold') }), stroke: new Stroke({ color: white, width: 2 }) }),
      text: new Text({ text: '유출 지점', offsetY: -16, font: '600 11px Pretendard, sans-serif', fill: new Fill({ color: white }), stroke: new Stroke({ color: ink, width: 3 }) }),
      zIndex: 10,
    }));
    const hulls = [new Feature(), new Feature(), new Feature()];
    const weathered = new Feature();
    const sea = new Feature();
    const beached = new Feature();
    source.addFeatures([...hulls, weathered, sea, beached, origin]);
    const map = new OlMap({
      target,
      layers: [
        new VectorLayer({
          source: new VectorSource({ url: `${ base }/demo/common/coastline.json`, format: new GeoJSON({ featureProjection: 'EPSG:3857' }) }),
          style: new Style({ stroke: new Stroke({ color: cssVar('--content-on-inverse-tertiary'), width: 1 }) }),
        }),
        new VectorLayer({ source }),
      ],
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: fromLonLat(ORIGIN), zoom: 9, minZoom: 6, maxZoom: 13 }),
    });
    map.getView().fit(VIEW_EXTENT);
    mapRef.current = map;
    layerRef.current = { source, hulls, weathered, sea, beached };
    const unbindZoom = bindShiftWheelZoom(map);
    return () => {
      unbindZoom();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [base]);

  useEffect(() => () => window.clearInterval(timerRef.current), []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const all = [...layer.hulls, layer.weathered, layer.sea, layer.beached];
    if (!sim) {
      all.forEach((f) => f.setGeometry(undefined));
      return;
    }
    const [r, g, b] = rgbOf(sim.oil.token);
    const [er, eg, eb] = rgbOf('--color-brand-primary-light');
    const ink = cssVar('--bg-inverse-bolder');
    layer.sea.setStyle(new Style({ image: new CircleStyle({ radius: 2.2, fill: new Fill({ color: [r, g, b, 0.9] }) }) }));
    layer.weathered.setStyle(new Style({ image: new CircleStyle({ radius: 1.6, fill: new Fill({ color: [r, g, b, 0.18] }) }) }));
    layer.beached.setStyle(new Style({ image: new CircleStyle({ radius: 2.8, fill: new Fill({ color: cssVar('--chart-risk-3') }), stroke: new Stroke({ color: ink, width: 0.8 }) }), zIndex: 2 }));
    layer.hulls[0].setStyle(new Style({ fill: new Fill({ color: [er, eg, eb, 0.06] }), stroke: new Stroke({ color: [er, eg, eb, 0.85], width: 1.5 }) }));
    layer.hulls[1].setStyle(new Style({ stroke: new Stroke({ color: [er, eg, eb, 0.5], width: 1, lineDash: [5, 4] }) }));
    layer.hulls[2].setStyle(new Style({ stroke: new Stroke({ color: [er, eg, eb, 0.28], width: 1, lineDash: [2, 4] }) }));

    const groups: number[][][] = [[], [], []];
    const frame = sim.pos[hour];
    const states = sim.state[hour];
    for (let i = 0; i < PARTICLES; i += 1) groups[states[i]].push(fromLonLat([frame[i * 2], frame[(i * 2) + 1]]));
    layer.sea.setGeometry(new MultiPoint(groups[SEA]));
    layer.beached.setGeometry(new MultiPoint(groups[BEACHED]));
    layer.weathered.setGeometry(new MultiPoint(groups[WEATHERED]));
    layer.hulls.forEach((f, k) => {
      const h = hour - k;
      if (h < 0) {
        f.setGeometry(undefined);
        return;
      }
      const pts: number[][] = [];
      const p = sim.pos[h];
      sim.state[h].forEach((s, i) => {
        if (s === SEA) pts.push(fromLonLat([p[i * 2], p[(i * 2) + 1]]));
      });
      f.setGeometry(hullOf(pts) ?? undefined);
    });
  }, [sim, hour]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      const next = Math.min(MAX_H, hour + STEP_H);
      setHour(next);
      if (next >= MAX_H) setPlaying(false);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [playing, hour]);

  const resetResult = () => {
    window.clearInterval(timerRef.current);
    setSim(null);
    setPhase('idle');
    setPlaying(false);
    setHour(0);
    setProgress(0);
  };

  const run = () => {
    if (!seaCells) return;
    resetResult();
    setPhase('running');
    const result = simulate(oil, volume, seaCells);
    let p = 0;
    timerRef.current = window.setInterval(() => {
      p += 5;
      setProgress(p);
      if (p < 100) return;
      window.clearInterval(timerRef.current);
      setSim(result);
      setPhase('done');
      setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }, 100);
  };

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (hour >= MAX_H) setHour(0);
    setPlaying(true);
  };

  const stepBy = (d: number) => {
    setPlaying(false);
    setHour((h) => Math.max(0, Math.min(MAX_H, h + (d * STEP_H))));
  };

  const fitView = () => mapRef.current?.getView().fit(VIEW_EXTENT, { duration: 400 });

  const stageIndex = STAGES.findIndex((s) => progress < s.until);
  const balance = useMemo(() => (sim && stat
    ? [
      { label: '해상잔존량', value: stat.sea, swatch: { backgroundColor: `var(${ sim.oil.token })` } },
      { label: '연안부착량', value: stat.beached, swatch: { backgroundColor: 'var(--chart-risk-3)' } },
      { label: '풍화량', value: stat.weathered, swatch: { backgroundColor: `color-mix(in srgb, var(${ sim.oil.token }) 25%, transparent)` } },
    ]
    : []), [sim, stat]);

  const segment = (active: boolean) => `h-8 flex-1 rounded-md px-2 transition-colors disabled:cursor-not-allowed ${ active ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`;
  const stepButton = 'h-8 rounded-md border border-line-on-inverse px-3 text-xs font-medium transition-colors hover:bg-surface-inverse-bold disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line-on-inverse px-4 py-3'}>
        <p className={'text-sm font-semibold'}>{`가상 유류 유출 사고 · ${ shown.oil.label } ${ shown.volume }KL`}</p>
        <p className={'text-xs text-content-on-inverse-secondary tabular-nums'}>{`${ ORIGIN[1].toFixed(2) }°N ${ ORIGIN[0].toFixed(2) }°E · ${ formatKst(0) } KST 발생`}</p>
        <p className={'ml-auto text-xs text-content-on-inverse-tertiary'}>{phase === 'done' ? '예측 완료 · 48시간' : phase === 'running' ? '예측 계산 중' : '예측 대기'}</p>
      </div>

      <div className={'grid lg:grid-cols-[1fr_21rem]'}>
        <div className={'flex flex-col'}>
          <div className={'relative h-96 lg:h-140'}>
            <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={'가상 유출유 입자 확산 예측 지도. 시간 단계를 바꾸면 입자 위치가 갱신됩니다.'} />

            <ul className={'absolute top-3 left-3 space-y-1 rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 px-3 py-2 text-[11px] text-content-on-inverse-secondary backdrop-blur-sm'} aria-label={'범례'}>
              <li className={'flex items-center gap-1.5'}>
                <span className={'size-2 rounded-full'} style={{ backgroundColor: `var(${ shown.oil.token })` }} aria-hidden={true} />
                {`해상 부유 (${ shown.oil.group }유)`}
              </li>
              <li className={'flex items-center gap-1.5'}>
                <span className={'size-2 rounded-full bg-risk-3'} aria-hidden={true} />
                {'연안부착'}
              </li>
              <li className={'flex items-center gap-1.5'}>
                <span className={'size-2 rounded-full'} style={{ backgroundColor: `color-mix(in srgb, var(${ shown.oil.token }) 25%, transparent)` }} aria-hidden={true} />
                {'풍화 (증발·분산)'}
              </li>
              <li className={'flex items-center gap-1.5'}>
                <span className={'h-0 w-3 border-t border-dashed'} style={{ borderColor: 'var(--color-brand-primary-light)' }} aria-hidden={true} />
                {'1·2시간 전 확산 범위'}
              </li>
            </ul>

            {phase !== 'done' && (
              <p className={'absolute inset-x-0 bottom-16 mx-auto w-fit max-w-[80%] rounded-lg bg-surface-inverse-bold/85 px-3 py-2 text-center text-xs text-content-on-inverse-secondary backdrop-blur-sm'}>
                {phase === 'running' ? '확산 예측을 계산하고 있습니다' : '오른쪽에서 사고 정보를 확인하고 확산 예측을 실행하세요'}
              </p>
            )}

            <MapControls mapRef={mapRef} onReset={fitView} className={'absolute right-3 bottom-3'} />
          </div>

          <div className={'flex flex-wrap items-center gap-2 border-t border-line-on-inverse px-4 py-3'}>
            <button type={'button'} onClick={() => stepBy(-1)} disabled={!sim || hour === 0} className={stepButton}>{'이전'}</button>
            <button type={'button'} onClick={togglePlay} disabled={!sim} aria-pressed={playing} className={stepButton}>{playing ? '일시정지' : '재생'}</button>
            <button type={'button'} onClick={() => stepBy(1)} disabled={!sim || hour >= MAX_H} className={stepButton}>{'다음'}</button>
            <input type={'range'} min={0} max={MAX_H} step={STEP_H} value={hour} disabled={!sim} onChange={(e) => { setPlaying(false); setHour(Number(e.target.value)); }} aria-label={'예측 시각'} className={'mx-2 min-w-32 flex-1 disabled:opacity-40'} style={{ accentColor: 'var(--color-brand-primary-light)' }} />
            <p className={'text-xs font-semibold tabular-nums'} aria-live={'polite'}>{`+${ hour }h · ${ formatKst(hour) }`}</p>
          </div>
        </div>

        <aside className={'space-y-5 border-t border-line-on-inverse p-5 text-sm lg:border-t-0 lg:border-l'}>
          <section>
            <h4 className={'text-xs font-semibold text-content-on-inverse-tertiary'}>{'사고정보 입력'}</h4>
            <label className={'mt-3 block text-xs text-content-on-inverse-secondary'} htmlFor={'oil-type'}>{'유종'}</label>
            <select id={'oil-type'} value={oilId} disabled={phase === 'running'} onChange={(e) => { setOilId(e.target.value as OilId); resetResult(); }} className={'mt-1 h-9 w-full rounded-lg border border-line-on-inverse bg-surface-inverse-bold px-2 text-sm text-content-on-inverse'}>
              {OILS.map((o) => <option key={o.id} value={o.id}>{`${ o.label } (${ o.group })`}</option>)}
            </select>
            <p className={'mt-3 text-xs text-content-on-inverse-secondary'} id={'oil-volume'}>{'유출량'}</p>
            <div className={'mt-1 flex rounded-lg border border-line-on-inverse p-0.5 text-xs font-medium'} role={'group'} aria-labelledby={'oil-volume'}>
              {VOLUMES.map((v) => <button key={v} type={'button'} aria-pressed={volume === v} disabled={phase === 'running'} onClick={() => { setVolume(v); resetResult(); }} className={segment(volume === v)}>{`${ v }KL`}</button>)}
            </div>
            <button type={'button'} onClick={run} disabled={!seaCells || phase === 'running'} className={'mt-4 h-10 w-full rounded-lg bg-interactive-primary text-sm font-semibold text-content-on-inverse transition-colors hover:bg-interactive-primary-hovered disabled:cursor-not-allowed disabled:opacity-50'}>
              {phase === 'running' ? `계산 중 ${ progress }%` : '확산 예측 실행'}
            </button>
            {loadError && <p className={'mt-2 text-xs text-content-danger'}>{'해역 자료를 불러오지 못했습니다'}</p>}
            {phase === 'running' && (
              <div className={'mt-3'} aria-live={'polite'}>
                <div className={'h-1.5 overflow-hidden rounded-full bg-surface-inverse-bold'} role={'progressbar'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={'예측 진행률'}>
                  <div className={'h-full bg-surface-brand transition-[width]'} style={{ width: `${ progress }%` }} />
                </div>
                <ol className={'mt-2 flex justify-between text-[11px]'}>
                  {STAGES.map((s, i) => (
                    <li key={s.label} className={i === stageIndex ? 'font-semibold text-content-on-inverse' : i < stageIndex ? 'text-content-on-inverse-secondary' : 'text-content-on-inverse-tertiary'}>{s.label}</li>
                  ))}
                </ol>
              </div>
            )}
          </section>

          <section className={'border-t border-line-on-inverse pt-4'}>
            <h4 className={'text-xs font-semibold text-content-on-inverse-tertiary'}>{sim ? `물질수지 · +${ hour }h` : '물질수지'}</h4>
            {sim && stat ? (
              <>
                <ul className={'mt-3 space-y-1.5 text-xs'}>
                  {balance.map((b) => (
                    <li key={b.label} className={'flex items-center justify-between gap-3'}>
                      <span className={'flex items-center gap-1.5 text-content-on-inverse-secondary'}>
                        <span className={'size-2.5 rounded-sm'} style={b.swatch} aria-hidden={true} />
                        {b.label}
                      </span>
                      <span className={'tabular-nums'}>{`${ kl(b.value, sim.volume) } · ${ pct(b.value) }`}</span>
                    </li>
                  ))}
                </ul>
                <div className={'mt-3'}>
                  <BalanceChart sim={sim} hour={hour} />
                  <div className={'mt-1 flex justify-between text-[10px] text-content-on-inverse-tertiary tabular-nums'}>
                    <span>{'0h'}</span>
                    <span>{'24h'}</span>
                    <span>{'48h'}</span>
                  </div>
                </div>
                <dl className={'mt-3 grid grid-cols-[6rem_1fr] gap-y-1.5 text-xs'}>
                  <dt className={'text-content-on-inverse-tertiary'}>{'오염해역면적'}</dt>
                  <dd className={'tabular-nums'}>{`${ stat.areaKm2.toFixed(1) }㎢`}</dd>
                  <dt className={'text-content-on-inverse-tertiary'}>{'해안도달시간'}</dt>
                  <dd className={`tabular-nums ${ sim.firstBeach !== null ? 'text-content-on-inverse' : 'text-content-on-inverse-secondary' }`}>{sim.firstBeach !== null ? `+${ sim.firstBeach }h · ${ formatKst(sim.firstBeach) }` : '48시간 내 도달 없음'}</dd>
                </dl>
              </>
            ) : (
              <p className={'mt-2 text-xs text-content-on-inverse-tertiary'}>{'예측을 실행하면 풍화량, 해상잔존량, 연안부착량과 오염해역면적이 시간별로 표시됩니다.'}</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
