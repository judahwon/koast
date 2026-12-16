import { useEffect, useMemo, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { LineString, Point } from 'ol/geom';
import { Circle as CircleStyle, Fill, RegularShape, Stroke, Style, Text } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { fromLonLat } from 'ol/proj';
import { bindShiftWheelZoom, MapControls } from './mapZoom';

const HOME_CENTER = fromLonLat([127.6, 35.95]);
const HOME_ZOOM = 6.9;

interface Props {
  base: string;
}

type LonLat = [number, number];
type Field = 'surface' | 'remote' | 'marine' | 'mobile';
type Status = 'ok' | 'warn' | 'error' | 'manual';

interface Station {
  id: string;
  field: Field;
  at: LonLat;
  status: Status;
  dailyMb: number;
}

interface Platform {
  id: string;
  label: string;
  kind: 'ship' | 'aircraft' | 'argo' | 'car';
  path: LonLat[];
}

const FIELDS: { id: Field; label: string; prefix: string }[] = [
  { id: 'surface', label: '지상', prefix: '지상' },
  { id: 'remote', label: '고층·원격', prefix: '원격' },
  { id: 'marine', label: '해양', prefix: '해양' },
  { id: 'mobile', label: '이동 관측', prefix: '이동' },
];

const STATUS: Record<Status, { label: string; token: string; dot: string }> = {
  ok: { label: '정상', token: '--border-success', dot: 'bg-surface-success-bold' },
  warn: { label: '주의', token: '--border-warning', dot: 'bg-surface-warning-bold' },
  error: { label: '오류', token: '--border-danger', dot: 'bg-surface-danger-bold' },
  manual: { label: '수동', token: '--content-on-inverse-tertiary', dot: 'bg-surface-disabled' },
};

const SURFACE: LonLat[] = [[126.98, 37.57], [126.7, 37.46], [127.0, 37.27], [127.73, 37.88], [128.9, 37.75], [127.95, 37.34], [127.49, 36.64], [127.38, 36.35], [128.73, 36.57], [129.36, 36.02], [128.6, 35.87], [127.15, 35.82], [126.85, 35.16], [126.39, 34.81], [127.66, 34.76], [129.07, 35.18], [129.31, 35.54], [128.08, 35.18], [126.53, 33.5], [126.56, 33.25], [126.45, 36.78], [126.71, 35.97], [127.92, 36.99], [128.59, 38.2], [129.4, 36.99]];
const REMOTE: LonLat[] = [[127.08, 37.42], [126.9, 35.4], [128.2, 36.1], [126.3, 33.38], [129.1, 37.4], [127.6, 35.3]];
const MARINE: LonLat[] = [[125.8, 36.2], [124.6, 37.2], [129.8, 36.4], [130.3, 37.5], [126.0, 33.2], [128.9, 34.0], [125.3, 34.6]];

const PLATFORMS: Platform[] = [
  { id: 'SHP-01', label: '기상관측선', kind: 'ship', path: [[126.3, 36.9], [125.6, 36.5], [125.2, 35.7], [125.5, 34.9], [126.1, 34.3], [126.9, 33.9]] },
  { id: 'AIR-01', label: '기상항공기', kind: 'aircraft', path: [[126.79, 37.56], [127.6, 37.2], [128.7, 36.6], [129.6, 36.0], [129.2, 35.2], [127.9, 35.0], [126.9, 35.8], [126.79, 37.56]] },
  { id: 'ARGO-01', label: 'Argo 플로트', kind: 'argo', path: [[130.2, 36.8], [130.35, 36.95], [130.3, 37.15], [130.55, 37.3], [130.7, 37.25], [130.85, 37.45]] },
  { id: 'CAR-01', label: '관측차량', kind: 'car', path: [[127.38, 36.35], [127.7, 36.0], [128.1, 35.75], [128.6, 35.87]] },
];

const mulberry32 = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const pickStatus = (rand: () => number = Math.random): Status => {
  const r = rand();
  return r < 0.8 ? 'ok' : r < 0.9 ? 'warn' : r < 0.96 ? 'error' : 'manual';
};

const createStations = (): Station[] => {
  const rand = mulberry32(20240312);
  const pick = () => pickStatus(rand);
  return [
    ...SURFACE.map((at, i) => ({ id: `지상-${ String(i + 1).padStart(2, '0') }`, field: 'surface' as Field, at, status: pick(), dailyMb: 40 + (rand() * 30) })),
    ...REMOTE.map((at, i) => ({ id: `원격-${ String(i + 1).padStart(2, '0') }`, field: 'remote' as Field, at, status: pick(), dailyMb: 900 + (rand() * 700) })),
    ...MARINE.map((at, i) => ({ id: `해양-${ String(i + 1).padStart(2, '0') }`, field: 'marine' as Field, at, status: pick(), dailyMb: 60 + (rand() * 50) })),
  ];
};

const pointAlong = (path: LonLat[], f: number): LonLat => {
  const segs = path.length - 1;
  const x = Math.min(segs - 1e-6, Math.max(0, f * segs));
  const i = Math.floor(x);
  const k = x - i;
  return [path[i][0] + ((path[i + 1][0] - path[i][0]) * k), path[i][1] + ((path[i + 1][1] - path[i][1]) * k)];
};

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function Donut({ counts }: { counts: Record<Status, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  let acc = 0;
  const arcs = (Object.keys(STATUS) as Status[]).map((s) => {
    const start = acc / total;
    acc += counts[s];
    return { s, start, end: acc / total };
  });
  const r = 36;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox={'0 0 100 100'} className={'size-28 shrink-0 -rotate-90'} role={'img'} aria-label={`장비 상태: ${ arcs.map((a) => `${ STATUS[a.s].label } ${ counts[a.s] }`).join(', ') }`}>
      {arcs.map((a) => <circle key={a.s} cx={50} cy={50} r={r} fill={'none'} strokeWidth={14} strokeDasharray={`${ (a.end - a.start) * c } ${ c }`} strokeDashoffset={-a.start * c} style={{ stroke: `var(${ STATUS[a.s].token })` }} />)}
    </svg>
  );
}

export default function ImodDemo({ base }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const layersRef = useRef<{ stations: VectorSource; platforms: Map<string, Feature<Point>>; tracks: Map<string, Feature<LineString>> } | null>(null);
  const [stations, setStations] = useState(createStations);
  const [fields, setFields] = useState<Field[]>(FIELDS.map((f) => f.id));
  const [progress, setProgress] = useState(0.15);
  const [selectedId, setSelectedId] = useState<string | null>('원격-01');
  const [minute, setMinute] = useState(0);
  const [ready, setReady] = useState(false);

  const counts = useMemo(() => {
    const result: Record<Status, number> = { ok: 0, warn: 0, error: 0, manual: 0 };
    stations.filter((s) => fields.includes(s.field)).forEach((s) => result[s.status]++);
    if (fields.includes('mobile')) result.ok += PLATFORMS.length;
    return result;
  }, [stations, fields]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setProgress((p) => (p >= 1 ? 0 : p + 0.01));
      setMinute((m) => m + 1);
      setStations((prev) => prev.map((s) => (Math.random() < 0.03 ? { ...s, status: s.status === 'ok' ? pickStatus() : 'ok' } : s)));
    }, 1200);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const white = cssVar('--content-on-inverse');
    const ink = cssVar('--bg-inverse-bolder');
    const accent = cssVar('--color-brand-primary-light');
    const stationSource = new VectorSource();
    const platforms = new Map<string, Feature<Point>>();
    const tracks = new Map<string, Feature<LineString>>();
    const platformSource = new VectorSource();

    PLATFORMS.forEach((p) => {
      const planned = new Feature(new LineString(p.path.map((x) => fromLonLat(x))));
      planned.setStyle(new Style({ stroke: new Stroke({ color: accent, width: 1, lineDash: [3, 5] }) }));
      const track = new Feature(new LineString([]));
      track.setStyle(new Style({ stroke: new Stroke({ color: accent, width: 2.5 }) }));
      const marker = new Feature(new Point(fromLonLat(p.path[0])));
      marker.set('id', p.id);
      marker.setStyle(new Style({
        image: new RegularShape({ points: p.kind === 'argo' ? 4 : 3, radius: 7, rotation: p.kind === 'argo' ? Math.PI / 4 : 0, fill: new Fill({ color: accent }), stroke: new Stroke({ color: ink, width: 1.5 }) }),
        text: new Text({ text: p.label, offsetY: -15, font: '600 11px Pretendard, sans-serif', fill: new Fill({ color: white }), stroke: new Stroke({ color: ink, width: 3 }) }),
      }));
      platforms.set(p.id, marker);
      tracks.set(p.id, track);
      platformSource.addFeatures([planned, track, marker]);
    });

    const statusStyles = Object.fromEntries((Object.keys(STATUS) as Status[]).map((s) => [s, new Style({ image: new CircleStyle({ radius: 5, fill: new Fill({ color: cssVar(STATUS[s].token) }), stroke: new Stroke({ color: ink, width: 1.5 }) }) })]));
    const selectedRing = new Style({ image: new CircleStyle({ radius: 10, stroke: new Stroke({ color: white, width: 2 }) }) });

    const map = new OlMap({
      target,
      layers: [
        new VectorLayer({
          source: new VectorSource({ url: `${ base }/demo/common/coastline.json`, format: new GeoJSON({ featureProjection: 'EPSG:3857' }) }),
          style: new Style({ stroke: new Stroke({ color: cssVar('--content-on-inverse-tertiary'), width: 1 }) }),
        }),
        new VectorLayer({ source: platformSource }),
        new VectorLayer({ source: stationSource, style: (f) => (f.get('selected') ? [selectedRing, statusStyles[f.get('status') as Status]] : statusStyles[f.get('status') as Status]) }),
      ],
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: HOME_CENTER, zoom: HOME_ZOOM, minZoom: 5, maxZoom: 10 }),
    });
    map.on('click', (e) => {
      const hit = map.forEachFeatureAtPixel(e.pixel, (f) => f.get('id') as string | undefined, { hitTolerance: 6 });
      if (hit) setSelectedId(hit);
    });
    map.on('pointermove', (e) => {
      target.style.cursor = map.hasFeatureAtPixel(e.pixel, { hitTolerance: 6 }) ? 'pointer' : '';
    });
    mapRef.current = map;
    layersRef.current = { stations: stationSource, platforms, tracks };
    const unbindZoom = bindShiftWheelZoom(map);
    setReady(true);
    return () => {
      unbindZoom();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      layersRef.current = null;
    };
  }, [base]);

  useEffect(() => {
    const layers = layersRef.current;
    if (!ready || !layers) return;
    layers.stations.clear();
    layers.stations.addFeatures(stations.filter((s) => fields.includes(s.field)).map((s) => new Feature({ geometry: new Point(fromLonLat(s.at)), id: s.id, status: s.status, selected: s.id === selectedId })));
    PLATFORMS.forEach((p) => {
      const visible = fields.includes('mobile');
      const pos = pointAlong(p.path, progress);
      const marker = layers.platforms.get(p.id);
      const track = layers.tracks.get(p.id);
      marker?.getGeometry()?.setCoordinates(visible ? fromLonLat(pos) : [NaN, NaN]);
      const done = Array.from({ length: 30 }, (_, i) => pointAlong(p.path, (progress * i) / 29));
      track?.getGeometry()?.setCoordinates(visible ? done.map((x) => fromLonLat(x)) : []);
    });
  }, [ready, stations, fields, progress, selectedId]);

  const resetView = () => mapRef.current?.getView().animate({ center: HOME_CENTER, zoom: HOME_ZOOM, duration: 400 });

  const toggleField = (id: Field) => setFields((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]));

  const selectedStation = stations.find((s) => s.id === selectedId);
  const selectedPlatform = PLATFORMS.find((p) => p.id === selectedId);
  const clock = (offset: number) => {
    const total = (9 * 60) + minute - offset;
    return `${ String(Math.floor(total / 60) % 24).padStart(2, '0') }:${ String(((total % 60) + 60) % 60).padStart(2, '0') }`;
  };
  const totalMb = stations.filter((s) => fields.includes(s.field)).reduce((sum, s) => sum + s.dailyMb, 0);

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex flex-wrap items-center gap-2 border-b border-line-on-inverse p-2 text-xs font-medium'}>
        <span className={'px-2 text-content-on-inverse-tertiary'}>{'관측 분야'}</span>
        {FIELDS.map((f) => (
          <button key={f.id} type={'button'} aria-pressed={fields.includes(f.id)} onClick={() => toggleField(f.id)} className={`h-8 rounded-md border px-3 transition-colors ${ fields.includes(f.id) ? 'border-transparent bg-surface-inverse-bold text-content-on-inverse' : 'border-line-on-inverse text-content-on-inverse-tertiary hover:text-content-on-inverse' }`}>
            {f.label}
          </button>
        ))}
        <span className={'ml-auto pr-2 text-content-on-inverse-tertiary tabular-nums'}>{`${ clock(0) } 기준 · 1분 주기 갱신 (데모는 빠르게)`}</span>
      </div>

      <div className={'grid lg:grid-cols-[1fr_20rem]'}>
        <div className={'relative h-104 lg:h-140'}>
          <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={'관측소와 이동 관측 플랫폼 위치 지도. 표시를 누르면 상세 정보가 나옵니다.'} />
          <MapControls mapRef={mapRef} onReset={resetView} className={'absolute right-4 bottom-4'} />
        </div>
        <aside className={'space-y-6 border-t border-line-on-inverse p-5 lg:border-t-0 lg:border-l'}>
          <div className={'flex items-center gap-4'}>
            <Donut counts={counts} />
            <ul className={'space-y-1.5 text-sm'}>
              {(Object.keys(STATUS) as Status[]).map((s) => (
                <li key={s} className={'flex items-center gap-2'}>
                  <span className={`size-2.5 rounded-full ${ STATUS[s].dot }`} aria-hidden={true} />
                  <span className={'w-8 text-content-on-inverse-secondary'}>{STATUS[s].label}</span>
                  <span className={'font-semibold tabular-nums'}>{counts[s]}</span>
                </li>
              ))}
            </ul>
          </div>

          <dl className={'grid grid-cols-2 gap-3 text-sm'}>
            <div className={'rounded-lg border border-line-on-inverse p-3'}>
              <dt className={'text-xs text-content-on-inverse-tertiary'}>{'오늘 생산량'}</dt>
              <dd className={'mt-1 font-semibold tabular-nums'}>{`${ ((totalMb * (0.4 + (minute * 0.002))) / 1024).toFixed(2) }GB`}</dd>
            </div>
            <div className={'rounded-lg border border-line-on-inverse p-3'}>
              <dt className={'text-xs text-content-on-inverse-tertiary'}>{'오류 장비'}</dt>
              <dd className={'mt-1 font-semibold text-content-danger tabular-nums'}>{`${ counts.error }대`}</dd>
            </div>
          </dl>

          <div className={'rounded-lg border border-line-on-inverse p-4 text-sm'} aria-live={'polite'}>
            {selectedStation && (
              <>
                <div className={'flex items-center justify-between'}>
                  <p className={'font-semibold'}>{selectedStation.id}</p>
                  <span className={'flex items-center gap-1.5 text-xs'}>
                    <span className={`size-2 rounded-full ${ STATUS[selectedStation.status].dot }`} aria-hidden={true} />
                    {STATUS[selectedStation.status].label}
                  </span>
                </div>
                <dl className={'mt-3 grid grid-cols-[5rem_1fr] gap-y-1.5 text-xs'}>
                  <dt className={'text-content-on-inverse-tertiary'}>{'관측 분야'}</dt>
                  <dd>{FIELDS.find((f) => f.id === selectedStation.field)?.label}</dd>
                  <dt className={'text-content-on-inverse-tertiary'}>{'마지막 수신'}</dt>
                  <dd className={'tabular-nums'}>{selectedStation.status === 'error' ? `${ clock(37) } (37분 지연)` : selectedStation.status === 'manual' ? '수동 업로드' : clock(1)}</dd>
                  <dt className={'text-content-on-inverse-tertiary'}>{'일 생산량'}</dt>
                  <dd className={'tabular-nums'}>{`${ selectedStation.dailyMb.toFixed(0) }MB`}</dd>
                  <dt className={'text-content-on-inverse-tertiary'}>{'자료 형식'}</dt>
                  <dd>{selectedStation.field === 'remote' ? 'NetCDF' : 'CSV'}</dd>
                </dl>
              </>
            )}
            {selectedPlatform && (
              <>
                <p className={'font-semibold'}>{`${ selectedPlatform.label } · ${ selectedPlatform.id }`}</p>
                <dl className={'mt-3 grid grid-cols-[5rem_1fr] gap-y-1.5 text-xs'}>
                  <dt className={'text-content-on-inverse-tertiary'}>{'진행률'}</dt>
                  <dd className={'tabular-nums'}>{`${ Math.round(progress * 100) }%`}</dd>
                  <dt className={'text-content-on-inverse-tertiary'}>{'현재 위치'}</dt>
                  <dd className={'tabular-nums'}>{pointAlong(selectedPlatform.path, progress).map((v) => v.toFixed(2)).join(', ')}</dd>
                  <dt className={'text-content-on-inverse-tertiary'}>{'자료 형식'}</dt>
                  <dd>{selectedPlatform.kind === 'aircraft' ? 'ICARTT' : 'NetCDF'}</dd>
                </dl>
              </>
            )}
            {!selectedStation && !selectedPlatform && <p className={'text-content-on-inverse-tertiary'}>{'지도에서 관측소나 이동 관측 표시를 누르세요.'}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
