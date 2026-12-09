import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react';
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

import { bearingDeg, bearingLabel, boxOf, boxRing, boxSizeKm, distanceKm, heatGrid, interpolate, KM_PER_NM, offsetKm, parallelSweep, pathLengthKm, pathUntil, shareInside, simulateDrift, splitBox, type Box, type LonLat, type TargetClass } from './aisarDrift';

interface Props {
  base: string;
}

type Stage = 1 | 2 | 3 | 4;
type ViewMode = 'particles' | 'heat';

const CLASSES: TargetClass[] = [
  { id: 'vest', label: '구명조끼 착용', leeway: 0.024, leewaySd: 0.005 },
  { id: 'novest', label: '구명조끼 미착용', leeway: 0.012, leewaySd: 0.004 },
];

const SCENARIO = {
  lkp: [129.72, 35.93] as LonLat,
  steps: 24,
  particlesPerClass: 900,
  windSpeed: 9,
  windToward: 35,
  windVeerPerStep: 0.6,
  current: [0.12, 0.2] as [number, number],
  seed: 20241001,
  classes: CLASSES,
};

const REPORT_MINUTES = (19 * 60) + 20;
const PLAN_HOUR = 12;
const SWEEP_WIDTH_KM = 0.6;
const DETECT_CONFIDENCE = 87;

const SRUS = [
  { id: 'A', name: '경비함정', origin: '순찰 중 위치', start: [129.98, 36.16] as LonLat, speedKn: 15, spacingNm: 1 },
  { id: 'B', name: '연안구조정', origin: '출동 기지', start: [129.6, 36.02] as LonLat, speedKn: 20, spacingNm: 0.5 },
];

const STAGES: { id: Stage; label: string }[] = [
  { id: 1, label: '사고 정보' },
  { id: 2, label: '표류 예측' },
  { id: 3, label: '수색 계획' },
  { id: 4, label: '모니터링' },
];

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const toMap = (p: LonLat) => fromLonLat(p);
const ringOf = (box: Box) => boxRing(box).map(toMap);
const km2ToNm2 = (km2: number) => km2 / (KM_PER_NM * KM_PER_NM);
const HIDDEN = new Style();

const clockAt = (hour: number) => {
  const total = REPORT_MINUTES + Math.round(hour * 60);
  const day = 1 + Math.floor(total / 1440);
  const minutes = total % 1440;
  return `10월 ${ day }일 ${ String(Math.floor(minutes / 60)).padStart(2, '0') }:${ String(minutes % 60).padStart(2, '0') }`;
};

const timeOnly = (hour: number) => clockAt(hour).split(' ').pop();

const usePlan = () => useMemo(() => {
  const drift = simulateDrift(SCENARIO);
  const planPoints = CLASSES.flatMap((c) => drift.positions[c.id][PLAN_HOUR]);
  const core = boxOf(planPoints, 0.86);
  const halves = splitBox(core, 0.5);
  const aFirst = distanceKm(SRUS[0].start, halves[0].min) <= distanceKm(SRUS[0].start, halves[1].min);
  const areas = aFirst ? halves : [halves[1], halves[0]];

  const srus = SRUS.map((sru, i) => {
    const area = areas[i];
    const speedKmh = sru.speedKn * KM_PER_NM;
    const spacingKm = sru.spacingNm * KM_PER_NM;
    const pattern = parallelSweep(area, spacingKm, sru.start);
    const path = [sru.start, ...pattern];
    const transitKm = distanceKm(sru.start, pattern[0]);
    const patternKm = pathLengthKm(pattern);
    const arrive = transitKm / speedKmh;
    const finish = arrive + (patternKm / speedKmh);
    const size = boxSizeKm(area);
    const poc = shareInside(area, planPoints);
    const pod = 1 - Math.exp(-SWEEP_WIDTH_KM / spacingKm);
    return { ...sru, area, pattern, path, transitKm, patternKm, speedKmh, arrive, finish, areaNm2: km2ToNm2(size.width * size.height), pos: poc * pod };
  });

  const b = srus[1];
  const detectAt = b.arrive + ((b.finish - b.arrive) * 0.55);
  const bPos = pathUntil(b.path, b.speedKmh * detectAt).at(-1) as LonLat;
  const candidates = interpolate(drift.positions.novest, PLAN_HOUR + detectAt);
  const detectPos = candidates.reduce((best, p) => (distanceKm(bPos, p) < distanceKm(bPos, best) ? p : best));
  const monitorEnd = Math.ceil((Math.max(...srus.map((s) => s.finish)) + 0.25) * 12) / 12;

  const events = [
    { at: 0, text: `${ srus.map((s) => s.name).join('·') } 출동` },
    ...srus.map((s) => ({ at: s.arrive, text: `${ s.name } ${ s.id }구역 도착 · 평행선 수색 시작` })),
    { at: detectAt, text: `드론 영상 AI 탐지 · 표류자 추정 (신뢰도 ${ DETECT_CONFIDENCE }%)`, alert: true },
    { at: detectAt + 0.08, text: '탐지 위치를 현장 자원과 상황실에 공유' },
    ...srus.map((s) => ({ at: s.finish, text: `${ s.name } ${ s.id }구역 수색 완료` })),
  ].sort((x, y) => x.at - y.at);

  return { drift, srus, detectAt, detectPos, monitorEnd, events, totalPos: srus.reduce((sum, s) => sum + s.pos, 0) };
}, []);

export default function AisarDemo({ base }: Props) {
  const plan = usePlan();
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const sceneRef = useRef<ReturnType<typeof buildScene> | null>(null);
  const [stage, setStage] = useState<Stage>(1);
  const [driftHour, setDriftHour] = useState(0);
  const [monitorHour, setMonitorHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('particles');
  const [ready, setReady] = useState(false);

  const hour = stage === 1 ? 0 : stage === 2 ? driftHour : stage === 3 ? PLAN_HOUR : PLAN_HOUR + monitorHour;
  const hourRef = useRef({ stage, driftHour, monitorHour });
  useEffect(() => {
    hourRef.current = { stage, driftHour, monitorHour };
  }, [stage, driftHour, monitorHour]);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const scene = buildScene(plan, base);
    const map = new OlMap({
      target,
      layers: scene.layers,
      controls: [],
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({ center: toMap(SCENARIO.lkp), zoom: 10.5, minZoom: 6, maxZoom: 13 }),
    });
    mapRef.current = map;
    sceneRef.current = scene;
    setReady(true);
    return () => {
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      sceneRef.current = null;
    };
  }, [base, plan]);

  useEffect(() => {
    if (!ready) return;
    sceneRef.current?.update({ stage, hour, monitorHour, viewMode });
  }, [ready, stage, hour, monitorHour, viewMode]);

  const fitStage = (next: Stage, duration = 600) => {
    const map = mapRef.current;
    if (!map) return;
    const points: LonLat[] = next === 1
      ? [offsetKm(SCENARIO.lkp, -16, -10), offsetKm(SCENARIO.lkp, 16, 10)]
      : next === 2
        ? [SCENARIO.lkp, ...CLASSES.map((c) => plan.drift.centroids[c.id][SCENARIO.steps]), ...boxRing(boxOf(CLASSES.flatMap((c) => plan.drift.positions[c.id][SCENARIO.steps]), 0.99))]
        : [...plan.srus.flatMap((s) => [s.start, ...boxRing(s.area)]), SCENARIO.lkp];
    map.getView().fit(boundingExtent(points.map(toMap)), { padding: [48, 56, 96, 56], duration, maxZoom: 11 });
  };

  useEffect(() => {
    if (ready) fitStage(1, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const { stage: s, driftHour: d, monitorHour: m } = hourRef.current;
      if (s === 2) {
        if (d >= SCENARIO.steps) setPlaying(false);
        else setDriftHour(Math.min(SCENARIO.steps, d + 0.25));
      } else if (s === 4) {
        if (m >= plan.monitorEnd) setPlaying(false);
        else setMonitorHour(Math.min(plan.monitorEnd, m + (1 / 24)));
      }
    }, 70);
    return () => window.clearInterval(timer);
  }, [playing, plan.monitorEnd]);

  const goStage = (next: Stage, autoplay = false) => {
    setStage(next);
    setPlaying(autoplay);
    if (next === 2 && autoplay) setDriftHour(0);
    if (next === 4 && autoplay) setMonitorHour(0);
    fitStage(next);
  };

  const togglePlay = () => {
    if (!playing && stage === 2 && driftHour >= SCENARIO.steps) setDriftHour(0);
    if (!playing && stage === 4 && monitorHour >= plan.monitorEnd) setMonitorHour(0);
    setPlaying(!playing);
  };

  const zoomBy = (delta: number) => {
    const view = mapRef.current?.getView();
    view?.animate({ zoom: (view.getZoom() ?? 10) + delta, duration: 250 });
  };

  const iconButton = 'inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 text-content-on-inverse backdrop-blur-sm transition-colors hover:bg-surface-inverse-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring';
  const nextButton = 'mt-6 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-interactive-primary px-4 text-sm font-semibold text-content-interactive-inverse transition-colors hover:bg-interactive-primary-hovered focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring';

  return (
    <div className={'overflow-hidden rounded-2xl bg-surface-inverse-bolder text-content-on-inverse'}>
      <div className={'flex items-center gap-1 overflow-x-auto border-b border-line-on-inverse p-2'} role={'tablist'} aria-label={'수색구조 단계'}>
        {STAGES.map((s) => (
          <button
            key={s.id}
            type={'button'}
            role={'tab'}
            aria-selected={stage === s.id}
            onClick={() => goStage(s.id, s.id === 2 || s.id === 4)}
            className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring ${ stage === s.id ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`}
          >
            <span className={`inline-flex size-5 items-center justify-center rounded-full text-xs font-bold ${ stage === s.id ? 'bg-interactive-primary text-content-interactive-inverse' : 'border border-line-on-inverse' }`}>{s.id}</span>
            {s.label}
          </button>
        ))}
        <span className={'ml-auto hidden shrink-0 pr-2 text-xs text-content-on-inverse-tertiary sm:block'}>{'가상 시나리오'}</span>
      </div>

      <div className={'grid lg:h-160 lg:grid-cols-[20rem_1fr]'}>
        <div className={'relative order-1 h-104 lg:order-2 lg:h-auto'}>
          <div ref={targetRef} className={'absolute inset-0'} role={'application'} aria-label={'가상 해양 사고의 표류 예측과 수색 계획 지도. 드래그해서 이동할 수 있습니다.'} />

          <div className={'absolute top-4 right-4 flex flex-col gap-2'}>
            <button type={'button'} onClick={() => zoomBy(1)} className={iconButton} aria-label={'확대'}>
              <Plus className={'size-4'} aria-hidden={true} />
            </button>
            <button type={'button'} onClick={() => zoomBy(-1)} className={iconButton} aria-label={'축소'}>
              <Minus className={'size-4'} aria-hidden={true} />
            </button>
            <button type={'button'} onClick={() => fitStage(stage)} className={iconButton} aria-label={'지도 위치 초기화'} title={'지도 위치 초기화'}>
              <RotateCcw className={'size-4'} aria-hidden={true} />
            </button>
          </div>

          {stage !== 1 && (
            <div className={'absolute inset-x-4 bottom-4 flex flex-wrap items-center gap-3 rounded-xl border border-line-on-inverse bg-surface-inverse-bold/85 p-2.5 backdrop-blur-sm'}>
              {stage === 3
                ? <p className={'flex-1 px-1.5 text-sm text-content-on-inverse-secondary'}>{`${ clockAt(PLAN_HOUR) } 기준 예측으로 수립한 계획`}</p>
                : (
                  <>
                    <button type={'button'} onClick={togglePlay} className={iconButton} aria-label={playing ? '일시정지' : '재생'}>
                      {playing ? <Pause className={'size-4'} aria-hidden={true} /> : <Play className={'size-4'} aria-hidden={true} />}
                    </button>
                    <label className={'flex min-w-48 flex-1 items-center gap-3 text-sm'}>
                      <span className={'w-24 shrink-0 font-semibold tabular-nums'}>{clockAt(hour).replace('10월 ', '')}</span>
                      <input
                        type={'range'}
                        min={0}
                        max={stage === 2 ? SCENARIO.steps : plan.monitorEnd}
                        step={stage === 2 ? 0.25 : 1 / 12}
                        value={stage === 2 ? driftHour : monitorHour}
                        onChange={(e) => {
                          setPlaying(false);
                          if (stage === 2) setDriftHour(Number(e.target.value));
                          else setMonitorHour(Number(e.target.value));
                        }}
                        className={'w-full accent-brand-primary-light'}
                        aria-label={stage === 2 ? '신고 후 경과 시간' : '수색 시작 후 경과 시간'}
                      />
                    </label>
                  </>
                )}
              <div className={'flex rounded-lg border border-line-on-inverse p-0.5 text-xs font-medium'} role={'group'} aria-label={'표류 예측 표시 방식'}>
                {(['particles', 'heat'] as ViewMode[]).map((mode) => (
                  <button key={mode} type={'button'} aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)} className={`h-8 rounded-md px-3 transition-colors ${ viewMode === mode ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`}>
                    {mode === 'particles' ? '입자' : '히트맵'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className={'order-2 border-t border-line-on-inverse p-5 lg:order-1 lg:overflow-y-auto lg:border-t-0 lg:border-r'}>
          {stage === 1 && (
            <>
              <h4 className={'text-lg font-bold'}>{'사고 정보'}</h4>
              <dl className={'mt-4 divide-y divide-line-on-inverse text-sm'}>
                {[
                  ['신고 접수', `${ clockAt(0) } · 인근 어선 무전`],
                  ['사고 해역', '동해 중부 연안 해상 (가상 위치)'],
                  ['사고 선박', '4.9톤급 연안 어선 · 4명 승선'],
                  ['사고 경위', '기상 악화 중 전복된 것으로 추정'],
                  ['구조 현황', '3명 구조 · 1명 실종'],
                ].map(([label, value]) => (
                  <div key={label} className={'grid grid-cols-[5rem_1fr] gap-3 py-2.5'}>
                    <dt className={label === '구조 현황' ? 'text-content-danger' : 'text-content-on-inverse-tertiary'}>{label}</dt>
                    <dd className={'font-medium'}>{value}</dd>
                  </div>
                ))}
              </dl>
              <p className={'mt-4 text-xs leading-relaxed text-content-on-inverse-tertiary'}>{'사고가 등록되면 해당 해역의 해류·바람 예측자료와 관측소 정보를 바로 확인할 수 있습니다.'}</p>
              <button type={'button'} onClick={() => goStage(2, true)} className={nextButton}>
                {'표류 예측 실행'}
                <ArrowRight className={'size-4'} aria-hidden={true} />
              </button>
            </>
          )}

          {stage === 2 && <DriftPanel plan={plan} hour={driftHour} onNext={() => goStage(3)} buttonClass={nextButton} />}

          {stage === 3 && (
            <>
              <h4 className={'text-lg font-bold'}>{'AI 수색계획'}</h4>
              <p className={'mt-1 text-sm text-content-on-inverse-secondary'}>{`수색 성공률 ${ (plan.totalPos * 100).toFixed(1) }% · 자원 ${ plan.srus.length }척`}</p>
              <ul className={'mt-4 space-y-3'}>
                {plan.srus.map((s) => (
                  <li key={s.id} className={'rounded-lg border border-line-on-inverse p-3.5 text-sm'}>
                    <div className={'flex items-center justify-between gap-2'}>
                      <p className={'font-semibold'}>
                        <span className={`mr-2 inline-block size-2.5 rounded-full ${ s.id === 'A' ? 'bg-surface-warning-bold' : 'bg-surface-primary' }`} aria-hidden={true} />
                        {`${ s.name } · ${ s.id }구역`}
                      </p>
                      <span className={'text-xs font-semibold text-content-on-inverse-secondary tabular-nums'}>{`성공률 ${ (s.pos * 100).toFixed(1) }%`}</span>
                    </div>
                    <dl className={'mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs'}>
                      <dt className={'text-content-on-inverse-tertiary'}>{'수색 패턴'}</dt>
                      <dd>{`평행선 · 간격 ${ s.spacingNm }NM`}</dd>
                      <dt className={'text-content-on-inverse-tertiary'}>{'수색 면적'}</dt>
                      <dd className={'tabular-nums'}>{`${ s.areaNm2.toFixed(1) }NM²`}</dd>
                      <dt className={'text-content-on-inverse-tertiary'}>{`이동 (${ s.origin })`}</dt>
                      <dd className={'tabular-nums'}>{`${ (s.transitKm / KM_PER_NM).toFixed(1) }NM · ${ Math.round(s.arrive * 60) }분`}</dd>
                      <dt className={'text-content-on-inverse-tertiary'}>{'수색 시간'}</dt>
                      <dd className={'tabular-nums'}>{`${ timeOnly(PLAN_HOUR + s.arrive) } – ${ timeOnly(PLAN_HOUR + s.finish) }`}</dd>
                    </dl>
                  </li>
                ))}
              </ul>
              <p className={'mt-4 text-xs leading-relaxed text-content-on-inverse-tertiary'}>{'표류 입자가 몰린 구역을 자원 수만큼 나누고, 출발 위치에서 가까운 모서리부터 평행선 수색 항적을 만듭니다. 점선은 이동 경로입니다.'}</p>
              <button type={'button'} onClick={() => goStage(4, true)} className={nextButton}>
                {'수색 시작'}
                <ArrowRight className={'size-4'} aria-hidden={true} />
              </button>
            </>
          )}

          {stage === 4 && (
            <>
              <h4 className={'text-lg font-bold'}>{'수색 모니터링'}</h4>
              <ul className={'mt-4 space-y-2 text-sm'}>
                {plan.srus.map((s) => {
                  const status = monitorHour < s.arrive ? '이동 중' : monitorHour < s.finish ? `수색 중 ${ Math.round(((monitorHour - s.arrive) / (s.finish - s.arrive)) * 100) }%` : '수색 완료';
                  return (
                    <li key={s.id} className={'flex items-center justify-between rounded-lg border border-line-on-inverse px-3.5 py-2.5'}>
                      <span className={'font-medium'}>
                        <span className={`mr-2 inline-block size-2.5 rounded-full ${ s.id === 'A' ? 'bg-surface-warning-bold' : 'bg-surface-primary' }`} aria-hidden={true} />
                        {s.name}
                      </span>
                      <span className={'text-xs text-content-on-inverse-secondary tabular-nums'}>{status}</span>
                    </li>
                  );
                })}
              </ul>
              <h5 className={'mt-6 text-xs font-semibold text-content-on-inverse-tertiary'}>{'상황 기록'}</h5>
              <ol className={'mt-2 space-y-2 text-sm'} aria-live={'polite'}>
                {plan.events.filter((e) => e.at <= monitorHour).map((e) => (
                  <li key={e.text} className={`grid grid-cols-[3rem_1fr] gap-2 ${ 'alert' in e && e.alert ? 'font-semibold text-content-danger' : '' }`}>
                    <span className={'text-xs text-content-on-inverse-tertiary tabular-nums'}>{timeOnly(PLAN_HOUR + e.at)}</span>
                    <span>{e.text}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DriftPanel({ plan, hour, onNext, buttonClass }: { plan: ReturnType<typeof usePlan>; hour: number; onNext: () => void; buttonClass: string }) {
  const rows = CLASSES.map((c) => {
    const at = plan.drift.centroids[c.id][Math.min(SCENARIO.steps, Math.round(hour))];
    const km = distanceKm(SCENARIO.lkp, at);
    return { ...c, km, dir: km > 0.5 ? bearingLabel(bearingDeg(SCENARIO.lkp, at)) : '' };
  });
  const spread = boxSizeKm(boxOf(CLASSES.flatMap((c) => plan.drift.positions[c.id][Math.min(SCENARIO.steps, Math.round(hour))]), 0.9));

  return (
    <>
      <h4 className={'text-lg font-bold'}>{'표류 예측'}</h4>
      <p className={'mt-1 text-sm text-content-on-inverse-secondary'}>{`신고 후 ${ Math.floor(hour) }시간 경과`}</p>
      <ul className={'mt-4 space-y-2 text-sm'}>
        {rows.map((r) => (
          <li key={r.id} className={'flex items-center justify-between gap-3 rounded-lg border border-line-on-inverse px-3.5 py-2.5'}>
            <span className={'font-medium'}>
              <span className={`mr-2 inline-block size-2.5 rounded-full ${ r.id === 'vest' ? 'bg-surface-success-bold' : 'bg-brand-primary-light' }`} aria-hidden={true} />
              {r.label}
            </span>
            <span className={'text-xs text-content-on-inverse-secondary tabular-nums'}>{`${ r.km.toFixed(1) }km ${ r.dir }`}</span>
          </li>
        ))}
      </ul>
      <dl className={'mt-4 grid grid-cols-2 gap-y-1.5 text-xs'}>
        <dt className={'text-content-on-inverse-tertiary'}>{'입자 90% 범위'}</dt>
        <dd className={'text-right tabular-nums'}>{`${ spread.width.toFixed(1) } × ${ spread.height.toFixed(1) }km`}</dd>
        <dt className={'text-content-on-inverse-tertiary'}>{'모의 입자 수'}</dt>
        <dd className={'text-right tabular-nums'}>{`${ (SCENARIO.particlesPerClass * CLASSES.length).toLocaleString() }개`}</dd>
        <dt className={'text-content-on-inverse-tertiary'}>{'바람'}</dt>
        <dd className={'text-right'}>{`남서풍 ${ SCENARIO.windSpeed }m/s`}</dd>
      </dl>
      <p className={'mt-4 text-xs leading-relaxed text-content-on-inverse-tertiary'}>{'실종자가 구명조끼를 입었는지 알 수 없을 때는 두 경우를 함께 계산합니다. 흰 점선은 사고 해역에 투하한 위성 뜰개부이의 실제 이동 경로로, 입자 중심선과 비교해 모델을 보정하는 데 씁니다.'}</p>
      <button type={'button'} onClick={onNext} className={buttonClass}>
        {'수색 계획 수립'}
        <ArrowRight className={'size-4'} aria-hidden={true} />
      </button>
    </>
  );
}

function buildScene(plan: ReturnType<typeof usePlan>, base: string) {
  const c = {
    vest: cssVar('--border-success'),
    novest: cssVar('--color-brand-primary-light'),
    line: cssVar('--content-on-inverse'),
    muted: cssVar('--content-on-inverse-tertiary'),
    danger: cssVar('--content-danger'),
    sruA: cssVar('--border-warning'),
    sruB: cssVar('--content-on-inverse'),
    heat: [cssVar('--border-info'), cssVar('--border-success'), cssVar('--border-warning'), cssVar('--border-danger')],
    ink: cssVar('--bg-inverse-bolder'),
  };
  const font = (size: number) => `600 ${ size }px Pretendard, sans-serif`;
  const label = (text: string, color: string, offsetY = -16) => new Text({ text, offsetY, font: font(11), fill: new Fill({ color }), stroke: new Stroke({ color: c.ink, width: 3 }) });

  const coastline = new VectorLayer({
    source: new VectorSource({ url: `${ base }/demo/common/coastline.json`, format: new GeoJSON({ featureProjection: 'EPSG:3857' }) }),
    style: new Style({ stroke: new Stroke({ color: c.muted, width: 1 }) }),
  });

  const heatSource = new VectorSource();
  const heatStyles = c.heat.map((color) => new Style({ fill: new Fill({ color }) }));
  const heatLayer = new VectorLayer({ source: heatSource, opacity: 0.55, style: (f) => heatStyles[f.get('level') as number] });

  const particleStyles = { vest: new Style({ image: new CircleStyle({ radius: 1.7, fill: new Fill({ color: c.vest }) }) }), novest: new Style({ image: new CircleStyle({ radius: 1.7, fill: new Fill({ color: c.novest }) }) }) };
  const particles = CLASSES.map((cls) => ({ id: cls.id, features: plan.drift.positions[cls.id][0].map((p) => new Feature({ geometry: new Point(toMap(p)), cls: cls.id })) }));
  const particleLayer = new VectorLayer({ source: new VectorSource({ features: particles.flatMap((p) => p.features) }), style: (f) => particleStyles[f.get('cls') as TargetClass['id']], opacity: 0.8 });

  const centroids = CLASSES.map((cls) => {
    const f = new Feature(new LineString([]));
    f.set('style', new Style({ stroke: new Stroke({ color: cls.id === 'vest' ? c.vest : c.novest, width: 2.5 }) }));
    return { id: cls.id, f };
  });
  const buoyLine = new Feature(new LineString([]));
  buoyLine.set('style', new Style({ stroke: new Stroke({ color: c.line, width: 1.5, lineDash: [3, 4] }) }));
  const buoyPoint = new Feature(new Point(toMap(SCENARIO.lkp)));
  buoyPoint.set('style', new Style({ image: new CircleStyle({ radius: 4, fill: new Fill({ color: c.line }), stroke: new Stroke({ color: c.ink, width: 1.5 }) }), text: label('위성 뜰개부이', c.line, 14) }));

  const sruFeatures = plan.srus.map((s) => {
    const color = s.id === 'A' ? c.sruA : c.sruB;
    const area = new Feature(new Polygon([ringOf(s.area)]));
    area.set('style', new Style({ stroke: new Stroke({ color, width: 2 }), fill: new Fill({ color: 'rgba(255,255,255,0.04)' }), text: new Text({ text: `${ s.id }구역`, font: font(12), fill: new Fill({ color }), stroke: new Stroke({ color: c.ink, width: 3 }), overflow: true }) }));
    const transit = new Feature(new LineString([toMap(s.start), toMap(s.pattern[0])]));
    transit.set('style', new Style({ stroke: new Stroke({ color, width: 1.5, lineDash: [2, 5] }) }));
    const pattern = new Feature(new LineString(s.pattern.map(toMap)));
    pattern.set('style', new Style({ stroke: new Stroke({ color, width: 1.2, lineDash: [6, 4] }) }));
    const track = new Feature(new LineString([]));
    track.set('style', new Style({ stroke: new Stroke({ color, width: 3 }) }));
    const unit = new Feature(new Point(toMap(s.start)));
    unit.set('style', new Style({ image: new CircleStyle({ radius: 6, fill: new Fill({ color }), stroke: new Stroke({ color: c.ink, width: 2 }) }), text: label(s.name, color) }));
    const origin = new Feature(new Point(toMap(s.start)));
    origin.set('style', new Style({ image: new CircleStyle({ radius: 3.5, stroke: new Stroke({ color, width: 1.5 }), fill: new Fill({ color: c.ink }) }), text: label(s.origin, c.muted, 14) }));
    return { s, area, transit, pattern, track, unit, origin };
  });

  const detect = new Feature(new Point(toMap(plan.detectPos)));
  detect.set('style', [
    new Style({ image: new CircleStyle({ radius: 14, stroke: new Stroke({ color: c.danger, width: 2 }) }) }),
    new Style({ image: new CircleStyle({ radius: 4, fill: new Fill({ color: c.danger }) }), text: new Text({ text: `표류자 추정 · ${ DETECT_CONFIDENCE }%`, offsetY: -24, font: font(11), fill: new Fill({ color: '#fff' }), backgroundFill: new Fill({ color: c.danger }), padding: [3, 6, 3, 6] }) }),
  ]);

  const incident = new Feature(new Point(toMap(SCENARIO.lkp)));
  const incidentFull = [
    new Style({ image: new CircleStyle({ radius: 18, stroke: new Stroke({ color: c.danger, width: 1.5 }), fill: new Fill({ color: 'rgba(220,38,38,0.12)' }) }) }),
    new Style({ image: new CircleStyle({ radius: 5, fill: new Fill({ color: c.danger }), stroke: new Stroke({ color: '#fff', width: 2 }) }), text: new Text({ text: `신고 접수 · ${ timeOnly(0) }`, offsetY: -30, font: font(12), fill: new Fill({ color: '#fff' }), backgroundFill: new Fill({ color: c.danger }), padding: [4, 8, 4, 8] }) }),
  ];
  const incidentSmall = new Style({ image: new CircleStyle({ radius: 4, fill: new Fill({ color: c.danger }), stroke: new Stroke({ color: '#fff', width: 1.5 }) }), text: label('LKP', c.danger, -13) });

  const overlayFeatures = [
    ...centroids.map((x) => x.f),
    buoyLine,
    buoyPoint,
    ...sruFeatures.flatMap((x) => [x.area, x.transit, x.pattern, x.track, x.origin, x.unit]),
    detect,
    incident,
  ];
  overlayFeatures.forEach((f) => f.setStyle(HIDDEN));
  const overlayLayer = new VectorLayer({ source: new VectorSource({ features: overlayFeatures }) });

  const show = (f: Feature, visible: boolean) => f.setStyle(visible ? (f.get('style') as Style | Style[]) : HIDDEN);
  let heatKey = '';

  const centroidAt = (id: TargetClass['id'], h: number): LonLat => {
    const list = plan.drift.centroids[id];
    const i = Math.min(list.length - 1, Math.floor(h));
    const j = Math.min(list.length - 1, i + 1);
    const k = h - i;
    return [list[i][0] + ((list[j][0] - list[i][0]) * k), list[i][1] + ((list[j][1] - list[i][1]) * k)];
  };

  const update = ({ stage, hour, monitorHour, viewMode }: { stage: Stage; hour: number; monitorHour: number; viewMode: ViewMode }) => {
    const showDrift = stage !== 1;
    const positions = particles.map((p) => ({ ...p, points: interpolate(plan.drift.positions[p.id], hour) }));

    particleLayer.setVisible(showDrift && viewMode === 'particles');
    if (showDrift && viewMode === 'particles') positions.forEach((p) => p.points.forEach((pt, i) => p.features[i].getGeometry()?.setCoordinates(toMap(pt))));
    particleLayer.setOpacity(stage >= 3 ? 0.45 : 0.8);

    heatLayer.setVisible(showDrift && viewMode === 'heat');
    const key = `${ Math.round(hour * 4) }`;
    if (showDrift && viewMode === 'heat' && key !== heatKey) {
      heatKey = key;
      heatSource.clear();
      heatSource.addFeatures(heatGrid(positions.flatMap((p) => p.points), 0.012).map((cell) => new Feature({ geometry: new Polygon([ringOf(cell.box)]), level: cell.ratio < 0.2 ? 0 : cell.ratio < 0.45 ? 1 : cell.ratio < 0.7 ? 2 : 3 })));
    }

    const upto = Math.floor(hour);
    centroids.forEach((x) => {
      x.f.getGeometry()?.setCoordinates([...plan.drift.centroids[x.id].slice(0, upto + 1), centroidAt(x.id, hour)].map(toMap));
      show(x.f, stage === 2);
    });
    const buoyCount = Math.max(0, upto - 1);
    buoyLine.getGeometry()?.setCoordinates(plan.drift.buoy.slice(0, buoyCount).map(toMap));
    show(buoyLine, stage === 2 && buoyCount > 1);
    if (buoyCount > 0) buoyPoint.getGeometry()?.setCoordinates(toMap(plan.drift.buoy[buoyCount - 1]));
    show(buoyPoint, stage === 2 && buoyCount > 0);

    sruFeatures.forEach((x) => {
      const planned = stage >= 3;
      show(x.area, planned);
      show(x.transit, planned);
      show(x.pattern, planned);
      show(x.origin, planned);
      const travelled = pathUntil(x.s.path, x.s.speedKmh * (stage === 4 ? monitorHour : 0));
      x.track.getGeometry()?.setCoordinates(travelled.map(toMap));
      show(x.track, stage === 4 && travelled.length > 1);
      x.unit.getGeometry()?.setCoordinates(toMap(travelled.at(-1) as LonLat));
      show(x.unit, stage === 4);
    });

    show(detect, stage === 4 && monitorHour >= plan.detectAt);
    incident.setStyle(stage === 1 ? incidentFull : incidentSmall);
  };

  return { layers: [coastline, heatLayer, particleLayer, overlayLayer], update };
}
