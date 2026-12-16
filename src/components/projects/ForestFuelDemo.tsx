import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Point, Polygon } from 'ol/geom';
import { Circle, Fill, Stroke, Style } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { boundingExtent } from 'ol/extent';
import { fromLonLat } from 'ol/proj';
import { Flame, RotateCcw } from 'lucide-react';
import { bindShiftWheelZoom, MapControls } from './mapZoom';

type LayerMode = 'cover' | 'fuel';
type Status = 'PROCESS' | 'SUCCESS' | 'COMPLETE';

interface FirePoint {
  id: string;
  date: string;
  lon: number;
  lat: number;
  spread: number;
  angle: number;
}

interface EditRecord {
  id: number;
  title: string;
  cells: number;
  status: Status;
}

const COLS = 64;
const ROWS = 44;
// 원본 시스템이 발화 지점 주변을 자를 때 쓰는 한 변 약 45m(0.0004°) 정사각형을 격자 한 칸으로 삼는다.
const CELL = 0.0004;
const ORIGIN: [number, number] = [128.9, 37.62];
const BURNED = 999;
const SIZES = [150, 300, 450];

const COVERS: Record<number, { label: string; fuel: number }> = {
  110: { label: '주거지역', fuel: 14 },
  150: { label: '교통지역', fuel: 14 },
  210: { label: '논', fuel: 14 },
  220: { label: '밭', fuel: 1 },
  240: { label: '과수원', fuel: 2 },
  310: { label: '활엽수림', fuel: 9 },
  320: { label: '침엽수림', fuel: 10 },
  330: { label: '혼효림', fuel: 8 },
  410: { label: '자연초지', fuel: 3 },
  610: { label: '자연나지', fuel: 14 },
  710: { label: '내륙수', fuel: 14 },
  [BURNED]: { label: '화재지역', fuel: 14 },
};

const FUELS: Record<number, string> = {
  1: '1 짧은 풀',
  2: '2 풀·하층 임목',
  3: '3 긴 풀',
  8: '8 밀폐 임상 낙엽',
  9: '9 활엽수 낙엽',
  10: '10 임상 낙엽·하층',
  14: '연료 없음',
};

const FIRES: FirePoint[] = [
  { id: 'F-01', date: '2024.03.08', lon: 128.9085, lat: 37.6295, spread: 7.5, angle: 0.5 },
  { id: 'F-02', date: '2024.04.02', lon: 128.9185, lat: 37.6325, spread: 6, angle: -0.3 },
  { id: 'F-03', date: '2024.04.17', lon: 128.9125, lat: 37.6215, spread: 5, angle: 1.1 },
  { id: 'F-04', date: '2024.05.11', lon: 128.9205, lat: 37.6245, spread: 4, angle: 0.9 },
];

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// 토큰이 oklch 라 투명도를 얹으려고 캔버스에 칠해 sRGB 값을 읽는다.
const rgbOf = (name: string): [number, number, number] => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ctx) return [0, 0, 0];
  ctx.fillStyle = cssVar(name);
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
};

const wave = (x: number, y: number) => (Math.sin((x * 0.21) + (y * 0.07)) + Math.sin((x * 0.05) - (y * 0.19) + 1.3) + (Math.sin((x * 0.37) + (y * 0.29) + 2.1) * 0.5)) / 2.5;
const hash = (x: number, y: number) => {
  const v = Math.sin((x * 127.1) + (y * 311.7)) * 43758.5453;
  return v - Math.floor(v);
};

const buildCover = () => {
  const codes: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const river = 30 + (Math.sin(c * 0.12) * 5);
      const d = r - river;
      const relief = wave(c, r);
      const n = hash(c, r);
      let code: number;
      if (Math.abs(d) < 1) code = 710;
      else if (Math.abs(d - 3) < 0.6) code = 150;
      else if (Math.abs(d) < 6 && relief < 0.1) code = (c % 13 < 4 && d > 0) ? 110 : relief < -0.25 ? 210 : 220;
      else if (Math.abs(d) < 8 && relief < 0) code = n < 0.5 ? 240 : 220;
      else if (relief > 0.7 && n < 0.35) code = 610;
      else if (relief < -0.35 && n < 0.3) code = 410;
      else code = wave(c + 40, r + 17) > 0.15 ? 320 : wave(c - 9, r + 31) > -0.1 ? 330 : 310;
      codes.push(code);
    }
  }
  return codes;
};

const BASE_COVER = buildCover();

const cellOf = (lon: number, lat: number) => [Math.floor((lon - ORIGIN[0]) / CELL), Math.floor((lat - ORIGIN[1]) / CELL)] as const;

const boxOf = (fire: FirePoint, sizeM: number) => {
  const half = Math.round(sizeM / 45 / 2);
  const [c, r] = cellOf(fire.lon, fire.lat);
  return { c0: Math.max(0, c - half), c1: Math.min(COLS - 1, c + half), r0: Math.max(0, r - half), r1: Math.min(ROWS - 1, r + half) };
};

const burnGuess = (fire: FirePoint, cover: number[], sizeM: number) => {
  const [fc, fr] = cellOf(fire.lon, fire.lat);
  const { c0, c1, r0, r1 } = boxOf(fire, sizeM);
  const picked = new Set<number>();
  const ca = Math.cos(fire.angle);
  const sa = Math.sin(fire.angle);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const idx = (r * COLS) + c;
      if (COVERS[cover[idx]].fuel === 14) continue;
      const dx = c - fc;
      const dy = r - fr;
      const along = (dx * ca) + (dy * sa);
      const across = (-dx * sa) + (dy * ca);
      const reach = fire.spread * (1 + (hash(c, r) * 0.35));
      if (((along / reach) ** 2) + ((across / (reach * 0.55)) ** 2) <= 1) picked.add(idx);
    }
  }
  return picked;
};

export default function ForestFuelDemo() {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const sourcesRef = useRef<{ cells: VectorSource; marks: VectorSource } | null>(null);
  const [cover, setCover] = useState<number[]>(BASE_COVER);
  const [mode, setMode] = useState<LayerMode>('cover');
  const [fireId, setFireId] = useState(FIRES[0].id);
  const [sizeM, setSizeM] = useState(450);
  const [selection, setSelection] = useState<Set<number>>(() => burnGuess(FIRES[0], BASE_COVER, 450));
  const [records, setRecords] = useState<EditRecord[]>([]);
  const [ready, setReady] = useState(false);
  const fire = FIRES.find((f) => f.id === fireId) ?? FIRES[0];
  const box = useMemo(() => boxOf(fire, sizeM), [fire, sizeM]);
  const boxRef = useRef(box);
  const chooseRef = useRef<(id: string) => void>(() => {});

  const fitFire = useCallback((target: FirePoint, duration = 0) => {
    const half = (450 / 45 / 2) * CELL * 1.6;
    mapRef.current?.getView().fit(boundingExtent([fromLonLat([target.lon - half, target.lat - half]), fromLonLat([target.lon + half, target.lat + half])]), { padding: [24, 24, 24, 24], duration });
  }, []);

  const fitAll = useCallback((duration = 0) => {
    mapRef.current?.getView().fit(boundingExtent([fromLonLat(ORIGIN), fromLonLat([ORIGIN[0] + (COLS * CELL), ORIGIN[1] + (ROWS * CELL)])]), { padding: [16, 16, 16, 16], duration });
  }, []);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const cells = new VectorSource();
    const marks = new VectorSource();
    const cellLayer = new VectorLayer({ source: cells });
    const map = new OlMap({
      target,
      layers: [cellLayer, new VectorLayer({ source: marks })],
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: fromLonLat([ORIGIN[0] + (COLS * CELL / 2), ORIGIN[1] + (ROWS * CELL / 2)]), zoom: 14, minZoom: 13, maxZoom: 19 }),
    });
    map.on('click', (e) => {
      const fireHit = map.forEachFeatureAtPixel(e.pixel, (f) => f.get('fire') as string | undefined, { hitTolerance: 4 });
      if (fireHit) {
        chooseRef.current(fireHit);
        return;
      }
      const idx = map.forEachFeatureAtPixel(e.pixel, (f) => f.get('idx') as number | undefined, { layerFilter: (l) => l === cellLayer });
      if (idx === undefined) return;
      const c = idx % COLS;
      const r = Math.floor(idx / COLS);
      const { c0, c1, r0, r1 } = boxRef.current;
      if (c < c0 || c > c1 || r < r0 || r > r1) return;
      setSelection((prev) => {
        const next = new Set(prev);
        if (next.has(idx)) next.delete(idx);
        else next.add(idx);
        return next;
      });
    });
    map.on('pointermove', (e) => {
      target.style.cursor = map.hasFeatureAtPixel(e.pixel) ? 'pointer' : '';
    });
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const lon = ORIGIN[0] + (c * CELL);
        const lat = ORIGIN[1] + (r * CELL);
        cells.addFeature(new Feature({
          geometry: new Polygon([[[lon, lat], [lon + CELL, lat], [lon + CELL, lat + CELL], [lon, lat + CELL], [lon, lat]].map((p) => fromLonLat(p))]),
          idx: (r * COLS) + c,
        }));
      }
    }
    mapRef.current = map;
    sourcesRef.current = { cells, marks };
    const unbind = bindShiftWheelZoom(map);
    setReady(true);
    return () => {
      unbind();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      sourcesRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (ready) fitFire(fire, 500);
  }, [ready, fire, fitFire]);

  useEffect(() => {
    const sources = sourcesRef.current;
    if (!ready || !sources) return;
    const styleCache = new Map<string, Style>();
    const fillOf = (key: string) => {
      let s = styleCache.get(key);
      if (!s) {
        const color = cssVar(key);
        s = new Style({ fill: new Fill({ color }), stroke: new Stroke({ color, width: 0.5 }) });
        styleCache.set(key, s);
      }
      return s;
    };
    const dim = new Style({ fill: new Fill({ color: [...rgbOf('--bg-inverse-bolder'), 0.55] }) });
    const pick = new Style({ stroke: new Stroke({ color: cssVar('--chart-risk-3'), width: 2 }), zIndex: 2 });
    const { c0, c1, r0, r1 } = box;
    sources.cells.getFeatures().forEach((f) => {
      const idx = f.get('idx') as number;
      const code = cover[idx];
      const c = idx % COLS;
      const r = Math.floor(idx / COLS);
      const inside = c >= c0 && c <= c1 && r >= r0 && r <= r1;
      const base = fillOf(mode === 'cover' ? `--chart-lc-${ code }` : `--chart-fuel-${ COVERS[code].fuel }`);
      f.setStyle([base, ...(inside ? [] : [dim]), ...(selection.has(idx) ? [pick] : [])]);
    });
    boxRef.current = box;

    sources.marks.clear();
    const [x0, y0] = [ORIGIN[0] + (c0 * CELL), ORIGIN[1] + (r0 * CELL)];
    const [x1, y1] = [ORIGIN[0] + ((c1 + 1) * CELL), ORIGIN[1] + ((r1 + 1) * CELL)];
    const frame = new Feature(new Polygon([[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map((p) => fromLonLat(p))]));
    frame.setStyle(new Style({ stroke: new Stroke({ color: cssVar('--content-on-inverse'), width: 2, lineDash: [6, 4] }) }));
    sources.marks.addFeature(frame);
    FIRES.forEach((p) => {
      const active = p.id === fireId;
      const mark = new Feature({ geometry: new Point(fromLonLat([p.lon, p.lat])), fire: p.id });
      mark.setStyle(new Style({
        image: new Circle({ radius: active ? 8 : 6, fill: new Fill({ color: cssVar(active ? '--chart-risk-3' : '--chart-risk-2') }), stroke: new Stroke({ color: cssVar('--content-on-inverse'), width: 2 }) }),
        zIndex: 5,
      }));
      sources.marks.addFeature(mark);
    });
  }, [ready, cover, mode, selection, box, fireId]);

  const chooseFire = (id: string) => {
    const next = FIRES.find((f) => f.id === id) ?? FIRES[0];
    setFireId(id);
    setSelection(burnGuess(next, cover, sizeM));
  };

  useEffect(() => {
    chooseRef.current = chooseFire;
  });

  const changeSize = (size: number) => {
    setSizeM(size);
    setSelection(burnGuess(fire, cover, size));
  };

  const apply = () => {
    if (!selection.size) return;
    const id = Date.now();
    setCover((prev) => prev.map((code, idx) => (selection.has(idx) ? BURNED : code)));
    setRecords((prev): EditRecord[] => [{ id, title: `${ fire.id } 피해 범위 반영`, cells: selection.size, status: 'PROCESS' as const }, ...prev].slice(0, 5));
    setSelection(new Set());
    window.setTimeout(() => setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'SUCCESS' as const } : r))), 900);
  };

  const confirm = (id: number) => setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'COMPLETE' as const } : r)));

  const reset = () => {
    setCover(BASE_COVER);
    setRecords([]);
    setSelection(burnGuess(fire, BASE_COVER, sizeM));
  };

  const summary = useMemo(() => {
    const byCover = new Map<number, number>();
    selection.forEach((idx) => byCover.set(cover[idx], (byCover.get(cover[idx]) ?? 0) + 1));
    return [...byCover.entries()].sort((a, b) => b[1] - a[1]);
  }, [selection, cover]);

  const legend = mode === 'cover'
    ? Object.entries(COVERS).map(([code, v]) => ({ key: `--chart-lc-${ code }`, label: v.label }))
    : Object.entries(FUELS).map(([code, label]) => ({ key: `--chart-fuel-${ code }`, label }));

  const segment = (active: boolean) => `h-8 rounded-md px-3 transition-colors ${ active ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`;
  const statusLabel: Record<Status, string> = { PROCESS: '반영 중', SUCCESS: '검토 대기', COMPLETE: '확정' };

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex flex-wrap items-center gap-3 border-b border-line-on-inverse px-4 py-3'}>
        <p className={'text-sm font-semibold'}>{'산불 연료 격자 편집 (가상)'}</p>
        <div className={'flex rounded-lg border border-line-on-inverse p-0.5 text-xs font-medium'} role={'group'} aria-label={'표시 레이어'}>
          <button type={'button'} aria-pressed={mode === 'cover'} onClick={() => setMode('cover')} className={segment(mode === 'cover')}>{'토지피복'}</button>
          <button type={'button'} aria-pressed={mode === 'fuel'} onClick={() => setMode('fuel')} className={segment(mode === 'fuel')}>{'연료 모델'}</button>
        </div>
        <button type={'button'} onClick={reset} className={'ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-line-on-inverse px-3 text-xs text-content-on-inverse-secondary transition-colors hover:bg-surface-inverse-bold hover:text-content-on-inverse'}>
          <RotateCcw className={'size-3.5'} aria-hidden={true} />
          {'처음 자료로'}
        </button>
      </div>

      <div className={'grid lg:grid-cols-[1fr_22rem]'}>
        <div className={'relative h-104 lg:h-140'}>
          <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={'산불 발화 지점 주변의 토지피복 격자 지도. 점선 안의 격자를 눌러 피해 범위를 고칩니다.'} />
          <div className={'absolute top-3 left-3 max-w-56 rounded-lg border border-line-on-inverse bg-surface-inverse-bold/85 px-3 py-2 text-[11px] backdrop-blur-sm'}>
            <p className={'mb-1.5 text-xs font-semibold'}>{mode === 'cover' ? '토지피복 중분류' : '앤더슨 연료 모델'}</p>
            <ul className={'grid grid-cols-2 gap-x-3 gap-y-1'}>
              {legend.map(({ key, label }) => (
                <li key={key} className={'flex items-center gap-1.5 text-content-on-inverse-secondary'}>
                  <span className={'size-2.5 shrink-0 rounded-sm'} style={{ backgroundColor: `var(${ key })` }} aria-hidden={true} />
                  {label}
                </li>
              ))}
            </ul>
          </div>
          <MapControls mapRef={mapRef} onReset={() => fitAll(400)} className={'absolute right-3 bottom-3'} />
        </div>

        <aside className={'space-y-5 border-t border-line-on-inverse p-5 text-sm lg:border-t-0 lg:border-l'}>
          <div>
            <p className={'mb-2 text-xs text-content-on-inverse-tertiary'}>{'산불 위치 파일의 발화 지점'}</p>
            <div className={'grid grid-cols-2 gap-1.5'}>
              {FIRES.map((p) => (
                <button key={p.id} type={'button'} aria-pressed={p.id === fireId} onClick={() => chooseFire(p.id)} className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${ p.id === fireId ? 'border-line-on-inverse bg-surface-inverse-bold' : 'border-transparent text-content-on-inverse-secondary hover:bg-surface-inverse-bold' }`}>
                  <span className={'flex items-center gap-1.5 font-semibold text-content-on-inverse'}>
                    <Flame className={'size-3.5'} aria-hidden={true} />
                    {p.id}
                  </span>
                  <span className={'tabular-nums'}>{p.date}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className={'mb-2 text-xs text-content-on-inverse-tertiary'}>{'분석 범위 (한 변)'}</p>
            <div className={'flex rounded-lg border border-line-on-inverse p-0.5 text-xs font-medium'} role={'group'} aria-label={'분석 범위'}>
              {SIZES.map((s) => (
                <button key={s} type={'button'} aria-pressed={sizeM === s} onClick={() => changeSize(s)} className={`flex-1 ${ segment(sizeM === s) }`}>{`${ s }m`}</button>
              ))}
            </div>
          </div>

          <div aria-live={'polite'}>
            <p className={'mb-2 text-xs text-content-on-inverse-tertiary'}>{`피해 범위 후보 ${ selection.size }칸 · 약 ${ ((selection.size * 45 * 45) / 10000).toFixed(1) }ha`}</p>
            <ul className={'space-y-1 text-xs'}>
              {summary.slice(0, 4).map(([code, n]) => (
                <li key={code} className={'flex items-center justify-between gap-2'}>
                  <span className={'flex items-center gap-1.5'}>
                    <span className={'size-2.5 rounded-sm'} style={{ backgroundColor: `var(--chart-lc-${ code })` }} aria-hidden={true} />
                    {`${ COVERS[code].label } → 화재지역`}
                  </span>
                  <span className={'text-content-on-inverse-secondary tabular-nums'}>{`${ n }칸`}</span>
                </li>
              ))}
              {!summary.length && <li className={'text-content-on-inverse-tertiary'}>{'점선 안의 격자를 눌러 범위를 고릅니다.'}</li>}
            </ul>
            <button type={'button'} disabled={!selection.size} onClick={apply} className={'mt-3 h-9 w-full rounded-lg bg-content-on-inverse text-xs font-semibold text-content-primary transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40'}>{'화재지역으로 반영'}</button>
          </div>

          <div className={'border-t border-line-on-inverse pt-4'}>
            <p className={'mb-2 text-xs text-content-on-inverse-tertiary'}>{'편집 이력'}</p>
            <ul className={'space-y-1.5 text-xs'}>
              {records.map((r) => (
                <li key={r.id} className={'flex items-center justify-between gap-2'}>
                  <span>{`${ r.title } · ${ r.cells }칸`}</span>
                  {r.status === 'SUCCESS' ? (
                    <button type={'button'} onClick={() => confirm(r.id)} className={'rounded-full border border-line-on-inverse px-2 py-0.5 text-content-on-inverse transition-colors hover:bg-surface-inverse-bold'}>{'확정하기'}</button>
                  ) : (
                    <span className={`rounded-full px-2 py-0.5 ${ r.status === 'COMPLETE' ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary' }`}>{statusLabel[r.status]}</span>
                  )}
                </li>
              ))}
              {!records.length && <li className={'text-content-on-inverse-tertiary'}>{'아직 반영한 편집이 없습니다.'}</li>}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
