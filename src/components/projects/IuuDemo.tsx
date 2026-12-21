import { useEffect, useMemo, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import TopoJSON from 'ol/format/TopoJSON';
import { LineString, Point } from 'ol/geom';
import { Circle as CircleStyle, Fill, RegularShape, Stroke, Style, Text } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { boundingExtent } from 'ol/extent';
import { fromLonLat } from 'ol/proj';
import { bindShiftWheelZoom, MapControls } from './mapZoom';

interface Props {
  base: string;
  compact?: boolean;
}

type Eq = 'ok' | 'warn' | 'down' | 'unknown';
type Overall = 'normal' | 'warn' | 'danger';
type Op = '양승' | '투승' | '이동중' | '휴업';
type Scenario = 'normal' | 'net-down' | 'edge-down' | 'nas-down' | 'cam-down' | 'nas-full' | 'ai-off' | 'vp-lag' | 'rest-net-down';

interface Vessel {
  id: number;
  name: string;
  company: string;
  gear: string;
  species: string;
  area: string;
  op: Op;
  lat: number;
  lng: number;
  heading: number;
  speed: number;
  net: Eq;
  edge: Eq;
  blackbox: Eq;
  nas: Eq;
  nasPct: number;
  cams: Eq[];
  vp: Eq;
  ai: { name: string; state: Eq }[];
  reason: string;
  lastMin: number;
  status: Overall;
}

const EQ: Record<Eq, { label: string; dot: string; rank: number }> = {
  ok: { label: '정상', dot: 'bg-surface-success-bold', rank: 0 },
  unknown: { label: '알 수 없음', dot: 'bg-content-on-inverse-tertiary', rank: 1 },
  warn: { label: '주의', dot: 'bg-surface-warning-bold', rank: 2 },
  down: { label: '이상', dot: 'bg-surface-danger-bold', rank: 3 },
};

const OVERALL: Record<Overall, { label: string; dot: string; token: string; rank: number }> = {
  danger: { label: '장애', dot: 'bg-surface-danger-bold', token: '--bg-danger-bold', rank: 0 },
  warn: { label: '주의', dot: 'bg-surface-warning-bold', token: '--bg-warning-bold', rank: 1 },
  normal: { label: '정상', dot: 'bg-surface-success-bold', token: '--bg-success-bold', rank: 2 },
};

const RFMO_ZONES: { name: string; token: string }[] = [
  { name: 'WCPFC', token: '--chart-rfmo-wcpfc' },
  { name: 'IATTC', token: '--chart-rfmo-iattc' },
  { name: 'NPFC', token: '--chart-rfmo-npfc' },
  { name: 'SPRFMO', token: '--chart-rfmo-sprfmo' },
  { name: 'ICCAT', token: '--chart-rfmo-iccat' },
  { name: 'IOTC', token: '--chart-rfmo-iotc' },
  { name: 'SIOFA', token: '--chart-rfmo-siofa' },
  { name: 'SEAFO', token: '--chart-rfmo-seafo' },
  { name: 'CCAMLR', token: '--chart-rfmo-ccamlr' },
  { name: 'FAO 41', token: '--chart-rfmo-fao41' },
];
// 원본 자료의 '태평양중복'은 WCPFC 와 IATTC 가 겹치는 150°W~130°W 수역이라 WCPFC 로 칠한다.
const rfmoKey = (name: string) => (name === '태평양중복' ? 'WCPFC' : name);

const AI_MODELS = ['영상 블러', '어종 탐지', '어획량 식별', '보호종·부수어획 탐지', '투승·양승 감지', '토리라인 확인'];
const CATCH_MODELS = AI_MODELS.slice(0, 4);

// 원본 모니터링 화면의 목데이터 선단. 선박·선사 이름은 모두 가상이다.
const SPECS: { id: number; name: string; company: string; species: string; gear: string; area: string; op: Op; lat: number; lng: number; cams: number; scenario: Scenario }[] = [
  { id: 101, name: '제7청암호', company: '선사 A', species: '눈다랑어', gear: '연승', area: '중서부태평양', op: '이동중', lat: 3.2, lng: 158.4, cams: 6, scenario: 'net-down' },
  { id: 102, name: '제88금성호', company: '선사 B', species: '가다랑어', gear: '선망', area: '중서부태평양', op: '양승', lat: -4.8, lng: 165.1, cams: 8, scenario: 'edge-down' },
  { id: 103, name: '제305성해호', company: '선사 C', species: '오징어', gear: '채낚기', area: '남동태평양', op: '투승', lat: -18.6, lng: -77.8, cams: 6, scenario: 'nas-down' },
  { id: 104, name: '제21대봉호', company: '선사 A', species: '황다랑어', gear: '연승', area: '인도양', op: '양승', lat: -6.2, lng: 71.5, cams: 5, scenario: 'cam-down' },
  { id: 105, name: '제52해봉호', company: '선사 D', species: '이빨고기', gear: '저연승', area: '남대서양', op: '투승', lat: -33.4, lng: -18.2, cams: 6, scenario: 'nas-full' },
  { id: 106, name: '제17만호호', company: '선사 B', species: '눈다랑어', gear: '연승', area: '동부태평양', op: '이동중', lat: 5.8, lng: -120.4, cams: 6, scenario: 'ai-off' },
  { id: 107, name: '제705유성호', company: '선사 C', species: '가다랑어', gear: '선망', area: '중서부태평양', op: '양승', lat: -1.2, lng: 172.6, cams: 8, scenario: 'vp-lag' },
  { id: 108, name: '제9청천호', company: '선사 D', species: '명태', gear: '트롤', area: '북서태평양', op: '휴업', lat: 38.4, lng: 152.1, cams: 4, scenario: 'rest-net-down' },
  { id: 109, name: '제68대림호', company: '선사 A', species: '황다랑어', gear: '연승', area: '중서부태평양', op: '양승', lat: 8.1, lng: 148.9, cams: 6, scenario: 'normal' },
  { id: 110, name: '제12성일호', company: '선사 B', species: '눈다랑어', gear: '연승', area: '동부태평양', op: '투승', lat: -8.4, lng: -110.2, cams: 6, scenario: 'normal' },
  { id: 111, name: '제201금해호', company: '선사 C', species: '가다랑어', gear: '선망', area: '중서부태평양', op: '이동중', lat: 1.6, lng: 160.3, cams: 8, scenario: 'normal' },
  { id: 112, name: '제33태봉호', company: '선사 D', species: '오징어', gear: '채낚기', area: '남동태평양', op: '휴업', lat: -22.1, lng: -80.6, cams: 5, scenario: 'normal' },
  { id: 113, name: '제5창운호', company: '선사 A', species: '눈다랑어', gear: '연승', area: '인도양', op: '양승', lat: -9.6, lng: 82.4, cams: 6, scenario: 'normal' },
  { id: 114, name: '제108대성호', company: '선사 B', species: '황다랑어', gear: '연승', area: '중동부대서양', op: '투승', lat: 22.4, lng: -34.8, cams: 6, scenario: 'normal' },
  { id: 115, name: '제519청운호', company: '선사 C', species: '가다랑어', gear: '선망', area: '중서부태평양', op: '양승', lat: -3.1, lng: 168.7, cams: 8, scenario: 'normal' },
];

const worst = (states: Eq[]) => states.reduce<Eq>((acc, s) => (EQ[s].rank > EQ[acc].rank ? s : acc), 'ok');

const buildVessel = (spec: (typeof SPECS)[number]): Vessel => {
  const models = spec.gear === '연승' || spec.gear === '저연승' ? AI_MODELS : CATCH_MODELS;
  const v: Vessel = {
    ...spec,
    heading: (spec.id * 47) % 360,
    speed: spec.op === '휴업' ? 0.3 : 2 + (spec.id % 8),
    net: 'ok',
    edge: 'ok',
    blackbox: 'ok',
    nas: 'ok',
    nasPct: 40 + (spec.id % 30),
    cams: Array.from({ length: spec.cams }, () => 'ok'),
    vp: 'ok',
    ai: models.map((name) => ({ name, state: 'ok' })),
    reason: '전 항목 정상',
    lastMin: 2 + (spec.id % 7),
    status: 'normal',
  };
  const scenarios: Record<Scenario, () => void> = {
    'normal': () => {},
    'net-down': () => Object.assign(v, { net: 'down', lastMin: 180, reason: '위성 통신 끊김' }),
    'edge-down': () => Object.assign(v, { edge: 'down', lastMin: 42, reason: '엣지 컴퓨터 응답 없음' }),
    'nas-down': () => Object.assign(v, { nas: 'down', nasPct: 100, vp: 'warn', lastMin: 12, reason: 'NAS 마운트 실패, 영상 저장 불가' }),
    'cam-down': () => Object.assign(v, { cams: v.cams.map((c, i) => (i === 1 ? 'down' : c)), reason: '카메라 1대 응답 없음' }),
    'nas-full': () => Object.assign(v, { nas: 'warn', nasPct: 92, reason: 'NAS 사용량 92%, 여유 공간 부족' }),
    'ai-off': () => Object.assign(v, { ai: v.ai.map((m) => (m.name === '보호종·부수어획 탐지' ? { ...m, state: 'down' } : m)), reason: 'AI 모델 미동작: 보호종·부수어획 탐지' }),
    'vp-lag': () => Object.assign(v, { vp: 'warn', reason: '영상 처리 지연' }),
    'rest-net-down': () => Object.assign(v, { net: 'down', lastMin: 320, reason: '휴업 중 통신 끊김' }),
  };
  scenarios[spec.scenario]();
  // 통신이 끊기면 장비 값은 마지막 수신값이라 믿을 수 없으므로 '알 수 없음'으로 본다.
  if (v.net === 'down') {
    Object.assign(v, { edge: 'unknown', blackbox: 'unknown', nas: 'unknown', vp: 'unknown', cams: v.cams.map(() => 'unknown'), ai: v.ai.map((m) => ({ ...m, state: 'unknown' })) });
  }
  const danger = ['net-down', 'edge-down', 'nas-down', 'rest-net-down'].includes(spec.scenario);
  v.status = danger ? 'danger' : spec.scenario === 'normal' ? 'normal' : 'warn';
  return v;
};

const VESSELS = SPECS.map(buildVessel);

const mulberry32 = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// 태평양을 가운데 두려고 서경을 360° 더해 날짜변경선 동쪽으로 잇는다.
const toMap = (lng: number, lat: number) => fromLonLat([lng < 20 ? lng + 360 : lng, lat]);

// 지난 24시간 항적: 현재 위치에서 시간을 거슬러 한 시간씩 되짚는다. 조업 중이면 좁은 해역을 오가고, 이동 중이면 곧게 간다.
const trackOf = (v: Vessel) => {
  const rand = mulberry32(v.id);
  const points: [number, number][] = [[v.lng, v.lat]];
  let heading = v.heading;
  const hours = v.net === 'down' ? 24 - Math.ceil(v.lastMin / 60) : 24;
  for (let h = 0; h < hours; h += 1) {
    const fishing = v.op === '양승' || v.op === '투승';
    heading += fishing ? (rand() - 0.5) * 120 : (rand() - 0.5) * 12;
    const nm = v.op === '휴업' ? 0.4 * rand() : (fishing ? 4 : 10) * (0.6 + (rand() * 0.6));
    const [lng, lat] = points[points.length - 1];
    const rad = (heading * Math.PI) / 180;
    points.push([lng - (((nm / 60) * Math.sin(rad)) / Math.cos((lat * Math.PI) / 180)), lat - ((nm / 60) * Math.cos(rad))]);
  }
  return points;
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

const timeAgo = (min: number) => {
  if (min < 1) return '방금 전';
  if (min < 60) return `${ min }분 전`;
  return `${ Math.floor(min / 60) }시간 ${ min % 60 ? `${ min % 60 }분 ` : '' }전`;
};

const formatPos = (lat: number, lng: number) => `${ Math.abs(lat).toFixed(2) }°${ lat >= 0 ? 'N' : 'S' } ${ Math.abs(lng).toFixed(2) }°${ lng >= 0 ? 'E' : 'W' }`;

function EqRow({ label, state, note }: { label: string; state: Eq; note?: string }) {
  return (
    <li className={'flex items-center justify-between gap-3'}>
      <span className={'text-content-on-inverse-secondary'}>{label}</span>
      <span className={'flex items-center gap-1.5'}>
        {note && <span className={'text-content-on-inverse-tertiary tabular-nums'}>{note}</span>}
        <span className={`size-2 rounded-full ${ EQ[state].dot }`} aria-hidden={true} />
        {EQ[state].label}
      </span>
    </li>
  );
}

export default function IuuDemo({ base, compact = false }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const sourcesRef = useRef<{ vessels: VectorSource; track: VectorSource; rfmo: VectorLayer } | null>(null);
  const [vessels, setVessels] = useState(VESSELS);
  const [selectedId, setSelectedId] = useState(102);
  const [filter, setFilter] = useState<Overall | 'all'>('all');
  const [showRfmo, setShowRfmo] = useState(true);
  const [zones, setZones] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  const counts = useMemo(() => {
    const result: Record<Overall, number> = { danger: 0, warn: 0, normal: 0 };
    vessels.forEach((v) => result[v.status]++);
    return result;
  }, [vessels]);
  const fishing = vessels.filter((v) => v.op === '양승' || v.op === '투승').length;
  const commDown = vessels.filter((v) => v.net === 'down').length;
  const selected = vessels.find((v) => v.id === selectedId) ?? vessels[0];

  // 통신이 살아 있는 선박은 몇 분마다 상태를 보내고, 끊긴 선박은 마지막 통신 뒤로 시간만 흐른다.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setVessels((prev) => prev.map((v) => ({ ...v, lastMin: v.net === 'down' ? v.lastMin + 1 : (v.lastMin >= 5 ? 0 : v.lastMin + 1) })));
    }, 2000);
    return () => window.clearInterval(timer);
  }, []);

  const fitAll = (duration = 0) => {
    const map = mapRef.current;
    if (!map) return;
    map.getView().fit(boundingExtent(VESSELS.map((v) => toMap(v.lng, v.lat))), { padding: [72, 72, 72, 72], duration });
  };

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const land = new VectorLayer({
      source: new VectorSource({ url: `${ base }/demo/iuu/land-110m.topo.json`, format: new TopoJSON({ layers: ['land'] }) }),
      style: new Style({ fill: new Fill({ color: cssVar('--bg-inverse-bold') }) }),
    });
    const ink = cssVar('--bg-inverse-bolder');
    const zoneStyles = new Map(RFMO_ZONES.map(({ name, token }) => {
      const [r, g, b] = rgbOf(token);
      return [name, new Style({
        fill: new Fill({ color: [r, g, b, 0.16] }),
        stroke: new Stroke({ color: [r, g, b, 0.9], width: 1.4 }),
        text: new Text({ text: name, font: '600 10px Pretendard, sans-serif', fill: new Fill({ color: [r, g, b, 1] }), stroke: new Stroke({ color: ink, width: 3 }) }),
      })];
    }));
    // 수역이 겹치고 날짜변경선에서 잘려 같은 이름표가 여러 개 생기므로 겹치는 이름표는 숨긴다.
    const rfmo = new VectorLayer({
      declutter: true,
      source: new VectorSource({ url: `${ base }/demo/iuu/rfmo-zones.topo.json`, format: new TopoJSON({ layers: ['rfmo'] }) }),
      style: (f) => zoneStyles.get(rfmoKey(f.get('RFMO') as string)),
    });
    const track = new VectorSource();
    const vesselSource = new VectorSource({ wrapX: false });
    const map = new OlMap({
      target,
      layers: [land, rfmo, new VectorLayer({ source: track }), new VectorLayer({ source: vesselSource })],
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: fromLonLat([200, 0]), zoom: 1.6, minZoom: 1, maxZoom: 8 }),
    });
    map.on('click', (e) => {
      const hit = map.forEachFeatureAtPixel(e.pixel, (f) => f.get('id') as number | undefined, { hitTolerance: 6, layerFilter: (l) => l.getSource() === vesselSource });
      if (hit) setSelectedId(hit);
    });
    map.on('pointermove', (e) => {
      const onVessel = map.hasFeatureAtPixel(e.pixel, { hitTolerance: 6, layerFilter: (l) => l.getSource() === vesselSource });
      target.style.cursor = onVessel ? 'pointer' : '';
      const names = new Set<string>();
      if (rfmo.getVisible()) map.forEachFeatureAtPixel(e.pixel, (f) => void names.add(rfmoKey(f.get('RFMO') as string)), { layerFilter: (l) => l === rfmo });
      setZones((prev) => (prev.join() === [...names].join() ? prev : [...names]));
    });
    mapRef.current = map;
    sourcesRef.current = { vessels: vesselSource, track, rfmo };
    const unbindZoom = bindShiftWheelZoom(map);
    map.getView().fit(boundingExtent(VESSELS.map((v) => toMap(v.lng, v.lat))), { padding: [72, 72, 72, 72] });
    setReady(true);
    return () => {
      unbindZoom();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      sourcesRef.current = null;
    };
  }, [base]);

  const toggleRfmo = () => {
    sourcesRef.current?.rfmo.setVisible(!showRfmo);
    if (showRfmo) setZones([]);
    setShowRfmo(!showRfmo);
  };

  useEffect(() => {
    const sources = sourcesRef.current;
    if (!ready || !sources) return;
    const ink = cssVar('--bg-inverse-bolder');
    const white = cssVar('--content-on-inverse');
    const accent = cssVar('--color-brand-primary-light');
    sources.vessels.clear();
    sources.vessels.addFeatures(vessels.filter((v) => filter === 'all' || v.status === filter || v.id === selectedId).map((v) => {
      const feature = new Feature({ geometry: new Point(toMap(v.lng, v.lat)), id: v.id });
      const isSelected = v.id === selectedId;
      feature.setStyle([
        ...(isSelected ? [new Style({ image: new CircleStyle({ radius: 13, stroke: new Stroke({ color: white, width: 2 }) }) })] : []),
        new Style({
          image: new RegularShape({ points: 3, radius: isSelected ? 9 : 7, rotation: (v.heading * Math.PI) / 180, fill: new Fill({ color: cssVar(OVERALL[v.status].token) }), stroke: new Stroke({ color: ink, width: 1.5 }) }),
          text: isSelected ? new Text({ text: v.name, offsetY: -22, font: '600 12px Pretendard, sans-serif', fill: new Fill({ color: white }), stroke: new Stroke({ color: ink, width: 3 }) }) : undefined,
          zIndex: isSelected ? 2 : OVERALL[v.status].rank === 2 ? 0 : 1,
        }),
      ]);
      return feature;
    }));
    sources.track.clear();
    const points = trackOf(selected).map(([lng, lat]) => toMap(lng, lat));
    const line = new Feature(new LineString(points));
    line.setStyle(new Style({ stroke: new Stroke({ color: accent, width: 2, lineDash: [4, 4] }) }));
    sources.track.addFeature(line);
  }, [ready, vessels, filter, selectedId, selected]);

  const segment = (active: boolean) => `h-8 rounded-md px-3 transition-colors ${ active ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`;
  const hwState = worst([selected.edge, selected.blackbox, selected.nas, worst(selected.cams)]);

  return (
    <div className={`overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse ${ compact ? 'absolute inset-0 flex flex-col' : '' }`}>
      <div className={'flex flex-wrap items-center gap-3 border-b border-line-on-inverse px-4 py-3'}>
        <p className={'text-sm font-semibold'}>{`원양어선 전자 모니터링 선단 ${ vessels.length }척 (가상)`}</p>
        <ul className={'flex flex-wrap gap-3 text-xs text-content-on-inverse-secondary'}>
          <li>{`조업 중 ${ fishing }`}</li>
          <li>{`통신 끊김 ${ commDown }`}</li>
        </ul>
        <div className={'ml-auto flex rounded-lg border border-line-on-inverse p-0.5 text-xs font-medium'} role={'group'} aria-label={'종합 상태로 거르기'}>
          <button type={'button'} aria-pressed={filter === 'all'} onClick={() => setFilter('all')} className={segment(filter === 'all')}>{`전체 ${ vessels.length }`}</button>
          {(Object.keys(OVERALL) as Overall[]).map((s) => (
            <button key={s} type={'button'} aria-pressed={filter === s} onClick={() => setFilter(s)} className={`inline-flex items-center gap-1.5 ${ segment(filter === s) }`}>
              <span className={`size-2 rounded-full ${ OVERALL[s].dot }`} aria-hidden={true} />
              {`${ OVERALL[s].label } ${ counts[s] }`}
            </button>
          ))}
        </div>
      </div>

      <div className={compact ? 'flex min-h-0 flex-1' : 'grid lg:grid-cols-[1fr_22rem]'}>
        <div className={`relative ${ compact ? 'flex-1' : 'h-104 lg:h-160' }`}>
          <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={'원양어선 위치와 장비 상태 지도. 삼각형을 누르면 선박 정보와 지난 24시간 항적이 나옵니다.'} />

          <div className={'absolute top-4 left-4 flex flex-col items-start gap-2'}>
            <button type={'button'} aria-pressed={showRfmo} onClick={toggleRfmo} className={`rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 px-3 py-1.5 text-xs font-medium backdrop-blur-sm transition-colors ${ showRfmo ? 'text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`}>
              {showRfmo ? 'RFMO 협약수역 표시 중' : 'RFMO 협약수역 숨김'}
            </button>
            {showRfmo && (
              <ul className={`grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 px-3 py-2 text-[11px] backdrop-blur-sm ${ compact ? 'hidden sm:grid' : 'grid' }`} aria-label={'RFMO 협약수역 범례'}>
                {RFMO_ZONES.map(({ name, token }) => (
                  <li key={name} className={`flex items-center gap-1.5 transition-colors ${ zones.includes(name) ? 'font-semibold text-content-on-inverse' : 'text-content-on-inverse-secondary' }`}>
                    <span className={'size-2.5 rounded-sm border'} style={{ backgroundColor: `color-mix(in srgb, var(${ token }) 35%, transparent)`, borderColor: `var(${ token })` }} aria-hidden={true} />
                    {name}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {compact && (
            <p className={'absolute bottom-4 left-4 flex max-w-[calc(100%-6rem)] items-center gap-2 rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 px-3 py-2 text-xs backdrop-blur-sm'} aria-live={'polite'}>
              <span className={`size-2 shrink-0 rounded-full ${ OVERALL[selected.status].dot }`} aria-hidden={true} />
              <span className={'font-semibold'}>{selected.name}</span>
              <span className={'hidden truncate text-content-on-inverse-secondary sm:inline'}>{`${ OVERALL[selected.status].label } · ${ selected.op } · ${ selected.area }`}</span>
            </p>
          )}

          <MapControls mapRef={mapRef} onReset={() => fitAll(400)} className={'absolute right-4 bottom-4'} />
        </div>

        <aside className={`border-t border-line-on-inverse lg:border-t-0 lg:border-l ${ compact ? 'hidden' : '' }`}>
          <div className={'space-y-4 p-5 text-sm'} aria-live={'polite'}>
            <div className={'flex items-start justify-between gap-3'}>
              <div>
                <p className={'text-base font-semibold'}>{selected.name}</p>
                <p className={'mt-0.5 text-xs text-content-on-inverse-tertiary'}>{`${ selected.company } · ${ selected.gear } · ${ selected.species }`}</p>
              </div>
              <span className={'flex shrink-0 items-center gap-1.5 rounded-full border border-line-on-inverse px-2.5 py-1 text-xs font-semibold'}>
                <span className={`size-2 rounded-full ${ OVERALL[selected.status].dot }`} aria-hidden={true} />
                {OVERALL[selected.status].label}
              </span>
            </div>
            <p className={`rounded-lg px-3 py-2 text-xs ${ selected.status === 'normal' ? 'bg-surface-inverse-bold text-content-on-inverse-secondary' : 'bg-surface-inverse-bold text-content-on-inverse' }`}>{selected.reason}</p>
            <dl className={'grid grid-cols-[5.5rem_1fr] gap-y-1.5 text-xs'}>
              <dt className={'text-content-on-inverse-tertiary'}>{'조업 상태'}</dt>
              <dd>{`${ selected.op } · ${ selected.speed.toFixed(1) }kn`}</dd>
              <dt className={'text-content-on-inverse-tertiary'}>{'해역'}</dt>
              <dd>{selected.area}</dd>
              <dt className={'text-content-on-inverse-tertiary'}>{'위치'}</dt>
              <dd className={'tabular-nums'}>{formatPos(selected.lat, selected.lng)}</dd>
              <dt className={'text-content-on-inverse-tertiary'}>{'마지막 통신'}</dt>
              <dd className={`tabular-nums ${ selected.net === 'down' ? 'text-content-danger' : '' }`}>{timeAgo(selected.lastMin)}</dd>
            </dl>
            <ul className={'space-y-1.5 border-t border-line-on-inverse pt-3 text-xs'}>
              <EqRow label={'위성 통신'} state={selected.net} />
              <EqRow label={'선상 장비'} state={hwState} />
              <EqRow label={'NAS 저장소'} state={selected.nas} note={selected.net === 'down' ? undefined : `${ selected.nasPct }%`} />
              <EqRow label={'영상 처리'} state={selected.vp} />
            </ul>
            <div className={'text-xs'}>
              <p className={'text-content-on-inverse-tertiary'}>{`카메라 ${ selected.cams.length }대`}</p>
              <ul className={'mt-1.5 flex gap-1.5'} aria-label={'카메라 상태'}>
                {selected.cams.map((c, i) => (
                  <li key={i} className={'flex flex-col items-center gap-1'} title={`CAM ${ i + 1 } ${ EQ[c].label }`}>
                    <span className={`h-2 w-6 rounded-sm ${ EQ[c].dot }`} aria-hidden={true} />
                    <span className={'text-[10px] text-content-on-inverse-tertiary tabular-nums'}>{i + 1}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className={'text-xs'}>
              <p className={'text-content-on-inverse-tertiary'}>{'선상 AI 모델'}</p>
              <ul className={'mt-1.5 space-y-1'}>
                {selected.ai.map((m) => <EqRow key={m.name} label={m.name} state={m.state} />)}
              </ul>
            </div>
          </div>

        </aside>
      </div>
    </div>
  );
}
