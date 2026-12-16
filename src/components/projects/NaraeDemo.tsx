import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { LineString, Point, Polygon } from 'ol/geom';
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { boundingExtent } from 'ol/extent';
import { fromLonLat } from 'ol/proj';
import { bindShiftWheelZoom, MapControls } from './mapZoom';

interface Props {
  base: string;
}

type LonLat = [number, number];
type Hazard = 'combined' | 'turbulence' | 'icing' | 'convection';

interface Waypoint {
  name: string;
  at: LonLat;
}

const ROUTES: { id: string; label: string; points: Waypoint[] }[] = [
  {
    id: 'west',
    label: '인천 → 제주',
    points: [
      { name: 'RKSI', at: [126.45, 37.46] },
      { name: 'WP-1', at: [126.85, 36.95] },
      { name: 'WP-2', at: [127.05, 36.25] },
      { name: 'WP-3', at: [126.95, 35.55] },
      { name: 'WP-4', at: [126.72, 34.8] },
      { name: 'WP-5', at: [126.58, 34.15] },
      { name: 'RKPC', at: [126.49, 33.51] },
    ],
  },
  {
    id: 'east',
    label: '인천 → 김해',
    points: [
      { name: 'RKSI', at: [126.45, 37.46] },
      { name: 'WP-A', at: [127.2, 37.05] },
      { name: 'WP-B', at: [127.85, 36.55] },
      { name: 'WP-C', at: [128.35, 36.0] },
      { name: 'WP-D', at: [128.7, 35.55] },
      { name: 'RKPK', at: [128.94, 35.18] },
    ],
  },
];

const HAZARDS: { id: Hazard; label: string }[] = [
  { id: 'combined', label: '종합' },
  { id: 'turbulence', label: '난류' },
  { id: 'icing', label: '착빙' },
  { id: 'convection', label: '대류' },
];

const LEVEL_LABELS = ['안전', '주의', '경계', '위험', '매우 위험'];
const FORECAST_HOURS = [0, 3, 6, 9, 12];
const CRUISE_FT = 33000;

// 1,000~20,000ft 는 1,000ft, 21,000~39,000ft 는 2,000ft 간격, 그 위로 40,000·45,000ft 를 더해 32개 층이 된다.
const ALTITUDES = [...Array.from({ length: 20 }, (_, i) => (i + 1) * 1000), ...Array.from({ length: 10 }, (_, i) => 21000 + (i * 2000)), 40000, 45000];

const NM_PER_DEG = 60;
const distanceNm = (a: LonLat, b: LonLat) => Math.hypot((b[0] - a[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180), b[1] - a[1]) * NM_PER_DEG;

const blobs: Record<Exclude<Hazard, 'combined'>, { at: LonLat; r: number; alt: [number, number]; peak: number; move: LonLat }[]> = {
  turbulence: [
    { at: [126.55, 35.95], r: 0.5, alt: [24000, 40000], peak: 3.8, move: [0.07, -0.02] },
    { at: [127.75, 36.75], r: 0.4, alt: [26000, 38000], peak: 3.2, move: [0.06, -0.03] },
  ],
  icing: [
    { at: [127.2, 35.2], r: 0.6, alt: [7000, 18000], peak: 3.2, move: [0.04, 0.02] },
    { at: [127.6, 37.0], r: 0.4, alt: [9000, 16000], peak: 2.2, move: [0.05, 0] },
  ],
  convection: [
    { at: [126.0, 34.1], r: 0.35, alt: [2000, 38000], peak: 4.6, move: [0.06, 0.04] },
    { at: [128.3, 35.2], r: 0.3, alt: [3000, 34000], peak: 3.8, move: [0.03, 0.05] },
  ],
};

const hazardAt = (kind: Hazard, p: LonLat, alt: number, fh: number): number => {
  if (kind === 'combined') return Math.max(hazardAt('turbulence', p, alt, fh), hazardAt('icing', p, alt, fh), hazardAt('convection', p, alt, fh));
  let v = 0;
  for (const b of blobs[kind]) {
    const cx = b.at[0] + (b.move[0] * fh);
    const cy = b.at[1] + (b.move[1] * fh);
    const d2 = (((p[0] - cx) ** 2) + ((p[1] - cy) ** 2)) / (b.r ** 2);
    const mid = (b.alt[0] + b.alt[1]) / 2;
    const half = (b.alt[1] - b.alt[0]) / 2;
    const va = Math.max(0, 1 - (((alt - mid) / half) ** 2));
    v = Math.max(v, b.peak * Math.exp(-d2) * va);
  }
  return Math.min(4, Math.floor(v));
};

const sampleRoute = (points: Waypoint[], n: number) => {
  const legs = points.slice(1).map((p, i) => distanceNm(points[i].at, p.at));
  const total = legs.reduce((a, b) => a + b, 0);
  const marks = points.map((_, i) => legs.slice(0, i).reduce((a, b) => a + b, 0));
  const samples = Array.from({ length: n }, (_, k) => {
    const d = (k / (n - 1)) * total;
    const i = Math.min(legs.length - 1, marks.findLastIndex((m) => m <= d));
    const f = legs[i] === 0 ? 0 : (d - marks[i]) / legs[i];
    const a = points[i].at;
    const b = points[i + 1].at;
    const climb = Math.min(1, d / 110, (total - d) / 120);
    return { d, leg: i, at: [a[0] + ((b[0] - a[0]) * f), a[1] + ((b[1] - a[1]) * f)] as LonLat, alt: Math.max(1000, CRUISE_FT * climb) };
  });
  return { legs, total, marks, samples };
};

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const riskColors = () => [0, 1, 2, 3, 4].map((i) => cssVar(`--chart-risk-${ i }`));

function CrossSection({ route, hazard, fh }: { route: ReturnType<typeof sampleRoute> & { points: Waypoint[] }; hazard: Hazard; fh: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const colors = riskColors();
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    const left = 44;
    const bottom = 22;
    const plotW = w - left - 8;
    const plotH = h - bottom - 8;
    const rowH = plotH / ALTITUDES.length;
    const colW = plotW / route.samples.length;
    const ink = cssVar('--content-on-inverse-tertiary');

    route.samples.forEach((s, x) => {
      ALTITUDES.forEach((alt, y) => {
        const level = hazardAt(hazard, s.at, alt, fh);
        if (level === 0) return;
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = colors[level];
        ctx.fillRect(left + (x * colW), 8 + plotH - ((y + 1) * rowH), colW + 0.5, rowH + 0.5);
      });
    });
    ctx.globalAlpha = 1;

    const yOf = (alt: number) => {
      const idx = ALTITUDES.findIndex((a) => a >= alt);
      return 8 + plotH - ((Math.max(0, idx) + 0.5) * rowH);
    };
    ctx.strokeStyle = cssVar('--content-on-inverse');
    ctx.lineWidth = 2;
    ctx.beginPath();
    route.samples.forEach((s, x) => (x === 0 ? ctx.moveTo(left + (x * colW), yOf(s.alt)) : ctx.lineTo(left + (x * colW), yOf(s.alt))));
    ctx.stroke();

    ctx.fillStyle = ink;
    ctx.font = '11px Pretendard, sans-serif';
    ctx.textAlign = 'right';
    [10000, 20000, 30000, 40000].forEach((alt) => ctx.fillText(`${ alt / 1000 }k ft`, left - 6, yOf(alt) + 4));
    ctx.textAlign = 'center';
    route.points.forEach((p, i) => {
      const x = left + ((route.marks[i] / route.total) * plotW);
      ctx.fillText(p.name, Math.min(w - 20, Math.max(left + 14, x)), h - 6);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 8);
      ctx.lineTo(x, 8 + plotH);
      ctx.stroke();
    });
  }, [route, hazard, fh]);

  return <canvas ref={canvasRef} className={'h-56 w-full'} role={'img'} aria-label={'항로를 따라 자른 고도별 위험기상 연직 단면. 흰 선은 비행 고도입니다.'} />;
}

export default function NaraeDemo({ base }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const sourcesRef = useRef<{ route: VectorSource; grid: VectorSource } | null>(null);
  const [routeId, setRouteId] = useState(ROUTES[0].id);
  const [hazard, setHazard] = useState<Hazard>('combined');
  const [fh, setFh] = useState(0);
  const [ready, setReady] = useState(false);

  const routeDef = ROUTES.find((r) => r.id === routeId) ?? ROUTES[0];
  const route = useMemo(() => ({ ...sampleRoute(routeDef.points, 90), points: routeDef.points }), [routeDef]);
  const legRisk = useMemo(() => route.legs.map((_, i) => Math.max(0, ...route.samples.filter((s) => s.leg === i).map((s) => hazardAt(hazard, s.at, s.alt, fh)))), [route, hazard, fh]);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const route = new VectorSource();
    const grid = new VectorSource();
    const colors = riskColors();
    const gridStyles = colors.map((color) => new Style({ fill: new Fill({ color }) }));
    const map = new OlMap({
      target,
      layers: [
        new VectorLayer({ source: grid, opacity: 0.35, style: (f) => gridStyles[f.get('level') as number] }),
        new VectorLayer({
          source: new VectorSource({ url: `${ base }/demo/common/coastline.json`, format: new GeoJSON({ featureProjection: 'EPSG:3857' }) }),
          style: new Style({ stroke: new Stroke({ color: cssVar('--content-on-inverse-tertiary'), width: 1 }) }),
        }),
        new VectorLayer({ source: route }),
      ],
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: fromLonLat([127.5, 35.5]), zoom: 6.6, minZoom: 5, maxZoom: 10 }),
    });
    mapRef.current = map;
    sourcesRef.current = { route, grid };
    const unbindZoom = bindShiftWheelZoom(map);
    setReady(true);
    return () => {
      unbindZoom();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      sourcesRef.current = null;
    };
  }, [base]);

  const fitRoute = useCallback(() => {
    mapRef.current?.getView().fit(boundingExtent(routeDef.points.map((p) => fromLonLat(p.at))), { padding: [40, 90, 40, 90], duration: 400, maxZoom: 8 });
  }, [routeDef]);

  useEffect(() => {
    const sources = sourcesRef.current;
    const map = mapRef.current;
    if (!ready || !sources || !map) return;
    const colors = riskColors();
    const ink = cssVar('--bg-inverse-bolder');
    const white = cssVar('--content-on-inverse');

    sources.grid.clear();
    const cells: Feature[] = [];
    for (let lon = 124.5; lon < 130.5; lon += 0.2) {
      for (let lat = 32.6; lat < 38.6; lat += 0.2) {
        const level = hazardAt(hazard, [lon + 0.1, lat + 0.1], CRUISE_FT, fh);
        if (level > 0) cells.push(new Feature({ geometry: new Polygon([[[lon, lat], [lon + 0.2, lat], [lon + 0.2, lat + 0.2], [lon, lat + 0.2], [lon, lat]].map((p) => fromLonLat(p))]), level }));
      }
    }
    sources.grid.addFeatures(cells);

    sources.route.clear();
    routeDef.points.slice(1).forEach((p, i) => {
      const leg = new Feature(new LineString([fromLonLat(routeDef.points[i].at), fromLonLat(p.at)]));
      leg.setStyle([new Style({ stroke: new Stroke({ color: ink, width: 8 }) }), new Style({ stroke: new Stroke({ color: colors[legRisk[i]], width: 5 }) })]);
      sources.route.addFeature(leg);
    });
    routeDef.points.forEach((p, i) => {
      const airport = i === 0 || i === routeDef.points.length - 1;
      const f = new Feature(new Point(fromLonLat(p.at)));
      f.setStyle(new Style({
        image: new CircleStyle({ radius: airport ? 5 : 3, fill: new Fill({ color: airport ? white : ink }), stroke: new Stroke({ color: white, width: 1.5 }) }),
        text: new Text({ text: p.name, offsetX: 26, font: `${ airport ? 700 : 500 } 11px Pretendard, sans-serif`, fill: new Fill({ color: white }), stroke: new Stroke({ color: ink, width: 3 }) }),
      }));
      sources.route.addFeature(f);
    });
    fitRoute();
  }, [ready, routeDef, legRisk, hazard, fh, fitRoute]);

  const segmented = (active: boolean) => `h-8 rounded-md px-3 transition-colors ${ active ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`;

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex flex-wrap items-center gap-2 border-b border-line-on-inverse p-2 text-xs font-medium'}>
        <div className={'flex rounded-lg border border-line-on-inverse p-0.5'} role={'group'} aria-label={'항로'}>
          {ROUTES.map((r) => <button key={r.id} type={'button'} aria-pressed={routeId === r.id} onClick={() => setRouteId(r.id)} className={segmented(routeId === r.id)}>{r.label}</button>)}
        </div>
        <div className={'flex rounded-lg border border-line-on-inverse p-0.5'} role={'group'} aria-label={'위험기상 종류'}>
          {HAZARDS.map((h) => <button key={h.id} type={'button'} aria-pressed={hazard === h.id} onClick={() => setHazard(h.id)} className={segmented(hazard === h.id)}>{h.label}</button>)}
        </div>
        <div className={'flex rounded-lg border border-line-on-inverse p-0.5'} role={'group'} aria-label={'예보 시각'}>
          {FORECAST_HOURS.map((h) => <button key={h} type={'button'} aria-pressed={fh === h} onClick={() => setFh(h)} className={segmented(fh === h)}>{`+${ h }h`}</button>)}
        </div>
        <ul className={'ml-auto hidden items-center gap-3 pr-2 text-content-on-inverse-secondary xl:flex'}>
          {LEVEL_LABELS.slice(0, 4).map((label, i) => (
            <li key={label} className={'flex items-center gap-1.5'}>
              <span className={`size-2.5 rounded-sm ${ ['bg-risk-0', 'bg-risk-1', 'bg-risk-2', 'bg-risk-3'][i] }`} aria-hidden={true} />
              {label}
            </li>
          ))}
        </ul>
      </div>

      <div className={'grid lg:grid-cols-[1fr_20rem]'}>
        <div className={'relative h-96 lg:h-104'}>
          <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={'구간별 위험 등급으로 칠한 항로 지도'} />
          <p className={'absolute top-3 left-3 rounded-md bg-surface-inverse-bold/85 px-2.5 py-1.5 text-xs text-content-on-inverse-secondary backdrop-blur-sm'}>{`옅은 격자: 순항 고도 ${ CRUISE_FT.toLocaleString() }ft 의 위험 영역`}</p>
          <MapControls mapRef={mapRef} onReset={fitRoute} className={'absolute right-3 bottom-3'} />
        </div>
        <div className={'border-t border-line-on-inverse p-5 lg:border-t-0 lg:border-l'}>
          <h4 className={'text-sm font-semibold'}>{`구간별 ${ HAZARDS.find((h) => h.id === hazard)?.label } 위험`}</h4>
          <ol className={'mt-3 space-y-2 text-sm'}>
            {route.legs.map((nm, i) => (
              <li key={routeDef.points[i].name} className={'flex items-center justify-between gap-3 rounded-lg border border-line-on-inverse px-3 py-2'}>
                <span>{`${ routeDef.points[i].name } → ${ routeDef.points[i + 1].name }`}</span>
                <span className={'flex items-center gap-2 text-xs text-content-on-inverse-secondary tabular-nums'}>
                  {`${ Math.round(nm) }NM`}
                  <span className={`rounded px-1.5 py-0.5 font-semibold text-content-primary ${ ['bg-risk-0', 'bg-risk-1', 'bg-risk-2', 'bg-risk-3', 'bg-risk-4'][legRisk[i]] }`}>{LEVEL_LABELS[legRisk[i]]}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className={'mt-3 text-xs text-content-on-inverse-tertiary tabular-nums'}>{`총 ${ Math.round(route.total) }NM · 순항 고도 FL${ CRUISE_FT / 100 } 기준`}</p>
        </div>
      </div>

      <div className={'border-t border-line-on-inverse p-4'}>
        <p className={'mb-2 text-xs font-semibold text-content-on-inverse-tertiary'}>{`연직 단면 · 32개 고도층 · 예보 +${ fh }시간`}</p>
        <CrossSection route={route} hazard={hazard} fh={fh} />
      </div>
    </div>
  );
}
