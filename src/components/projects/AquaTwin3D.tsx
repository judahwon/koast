import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ViewControls } from './mapZoom';
import type { TwinAnchor, TwinScene, TwinTank } from './aquaTwin/twinScene';

export type TwinTone = 'CRITICAL' | 'MAJOR' | 'MINOR' | 'NORMAL';

export interface TwinTankInput {
  name: string;
  group: string;
  tone: TwinTone;
  issues: string[];
  waterLevel: number;
  eels: number;
}

interface Props {
  tanks: TwinTankInput[];
  selectedName: string;
  onSelect: (name: string) => void;
}

const TONES: { tone: TwinTone; label: string; dot: string }[] = [
  { tone: 'CRITICAL', label: '위험', dot: 'bg-surface-danger-bold' },
  { tone: 'MAJOR', label: '주요', dot: 'bg-risk-2' },
  { tone: 'MINOR', label: '경미', dot: 'bg-surface-warning-bold' },
  { tone: 'NORMAL', label: '정상', dot: 'bg-surface-success-bold' },
];
const toneOf = (tone: TwinTone) => TONES.find((t) => t.tone === tone) ?? TONES[3];

const COL_GAP = 3;
const ROW_GAP = 6;
const BODY_RADIUS = 0.9;
const REAL_GAP = 0.14;
const SPREAD = 1.2;
const HEIGHT_RATIO = 0.5;
const FIT_WIDTH_RATIO = 0.96;
const TOUR_STAY_MS = 2500;
const ZOOM_STEP = 1.15;
const ORBIT_STEP = Math.PI / 24;
const TOOLTIP_OFFSET = { x: 14, y: 18 };
const TOUR_CARD = { gap: 16, top: 60, side: 12 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// 원본 배치 규칙: 그룹마다 한 줄, 수조를 거의 붙여 보이도록 가장 가까운 이웃 거리만큼 키운다.
const layout = (tanks: TwinTankInput[]) => {
  const groups = [...new Set(tanks.map((t) => t.group))];
  const points = tanks.map((tank) => {
    const row = tanks.filter((t) => t.group === tank.group);
    const c = row.indexOf(tank);
    const r = groups.indexOf(tank.group);
    return { x: (c - ((row.length - 1) / 2)) * COL_GAP, y: (r - ((groups.length - 1) / 2)) * ROW_GAP };
  });
  let fill = 3;
  points.forEach((a, i) => points.slice(i + 1).forEach((b) => {
    fill = Math.min(fill, Math.hypot(a.x - b.x, a.y - b.y) / (BODY_RADIUS * 2 * (1 + REAL_GAP)));
  }));
  return { points, fill: Math.max(1, fill) };
};

export default function AquaTwin3D({ tanks, selectedName, onSelect }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TwinScene | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const tourCards = useRef(new Map<number, HTMLElement>());
  const pointerAt = useRef({ x: 0, y: 0, dragging: false });
  const latest = useRef({ tanks, onSelect, selectedName, twinTanks: [] as TwinTank[] });
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const [lens, setLens] = useState<'status' | 'alarm'>('status');
  const [legendPick, setLegendPick] = useState<TwinTone | null>(null);
  const [tour, setTour] = useState<{ stops: number[][]; index: number } | null>(null);
  const [tourPaused, setTourPaused] = useState(false);
  const [tourArrived, setTourArrived] = useState(false);
  const touring = tour !== null;
  const tourIds = tour?.stops[tour.index] ?? null;

  const idOf = useCallback((name: string) => tanks.findIndex((t) => t.name === name) + 1, [tanks]);
  const tankOf = (id: number | null) => (id === null ? undefined : tanks[id - 1]);

  const placed = useMemo(() => layout(tanks), [tanks]);
  // 2초마다 오는 센서 값 중 3D 모습을 바꾸는 것만 키로 묶어, 그대로면 장면을 다시 짓지 않는다.
  const lookKey = tanks.map((t) => `${ t.tone }|${ t.issues.join(',') }|${ Math.round(t.waterLevel * 20) }|${ t.eels }`).join(';');
  const twinTanks: TwinTank[] = useMemo(() => tanks.map((tank, i) => ({
    id: i + 1,
    name: tank.name,
    group: tank.group,
    shape: 'cylinder',
    heightRatio: HEIGHT_RATIO / placed.fill,
    status: 'online',
    severity: tank.tone === 'NORMAL' ? null : tank.tone,
    tone: tank.tone,
    waterLevel: Math.round(tank.waterLevel * 20) / 20,
    eels: tank.eels,
    sign: { title: tank.name, key: tank.tone, popup: lens === 'alarm' ? tank.issues : null, loud: tank.tone !== 'NORMAL' },
    x: placed.points[i].x * SPREAD,
    y: placed.points[i].y * SPREAD,
    rot: 0,
    scale: placed.fill,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [lookKey, placed, lens]);

  useEffect(() => {
    latest.current = { tanks, onSelect, selectedName, twinTanks };
  });

  const onFrame = useCallback((anchors: Map<number, TwinAnchor>, width: number) => {
    tourCards.current.forEach((el, id) => {
      const at = anchors.get(id);
      if (!at) return;
      const x = clamp(at.x - (el.offsetWidth / 2), TOUR_CARD.side, Math.max(TOUR_CARD.side, width - el.offsetWidth - TOUR_CARD.side));
      const y = Math.max(TOUR_CARD.top, at.y - el.offsetHeight - TOUR_CARD.gap);
      el.style.transform = `translate3d(${ Math.round(x) }px,${ Math.round(y) }px,0)`;
      el.style.visibility = at.visible ? 'visible' : 'hidden';
    });
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let scene: TwinScene | null = null;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // three 와 장면 코드는 무거워서 이 데모가 보일 때만 불러온다.
    import('./aquaTwin/twinScene').then(({ TwinScene: Scene }) => {
      if (disposed) return;
      try {
        scene = new Scene(host, {
          onSelect: (id) => {
            if (id === null) return;
            setTour(null);
            const name = latest.current.tanks[id - 1]?.name;
            if (name) latest.current.onSelect(name);
          },
          onHover: setHovered,
          onInteract: () => {
            setTourPaused(true);
            setTourArrived(true);
          },
          onFrame,
        }, reducedMotion);
      } catch {
        setFailed(true);
        return;
      }
      sceneRef.current = scene;
      const { tanks: current, selectedName: picked, twinTanks: built } = latest.current;
      scene.setTanks(built);
      scene.setSelected(current.findIndex((t) => t.name === picked) + 1 || null);
      scene.fitAll(FIT_WIDTH_RATIO);
    }).catch(() => setFailed(true));
    return () => {
      disposed = true;
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [onFrame]);

  useEffect(() => {
    sceneRef.current?.setTanks(twinTanks);
  }, [twinTanks]);

  useEffect(() => {
    sceneRef.current?.setSelected(idOf(selectedName) || null);
  }, [selectedName, idOf]);

  useEffect(() => {
    sceneRef.current?.setHighlighted(hovered);
  }, [hovered]);

  const focusIds = useMemo(() => {
    if (tourIds !== null) return tourIds;
    if (legendPick === null) return null;
    return tanks.flatMap((t, i) => (t.tone === legendPick ? [i + 1] : []));
  }, [tourIds, legendPick, tanks]);
  useEffect(() => {
    sceneRef.current?.setFocus(focusIds);
  }, [focusIds]);

  useEffect(() => {
    sceneRef.current?.setSignsVisible(!touring);
    sceneRef.current?.setTourLook(touring);
  }, [touring]);

  const startTour = () => {
    const stops = sceneRef.current?.tourStops() ?? [];
    if (stops.length === 0) return;
    setLegendPick(null);
    setTourPaused(false);
    setTourArrived(false);
    setTour({ stops, index: 0 });
  };
  const moveTour = useCallback((step: number) => {
    setTourArrived(false);
    setTour((prev) => prev && { ...prev, index: (prev.index + step + prev.stops.length) % prev.stops.length });
  }, []);

  const toured = useRef(false);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (tourIds !== null) {
      toured.current = true;
      scene.tourTo(tourIds, () => setTourArrived(true));
    } else if (toured.current) {
      toured.current = false;
      scene.fitAll(FIT_WIDTH_RATIO, 0, true);
    }
  }, [tourIds]);

  useEffect(() => {
    if (tourIds === null || !tourArrived || tourPaused) return;
    const timer = window.setTimeout(() => moveTour(1), TOUR_STAY_MS);
    return () => window.clearTimeout(timer);
  }, [tourIds, tourArrived, tourPaused, moveTour]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey) return;
      e.preventDefault();
      // 브라우저에 따라 Shift+휠이 가로 스크롤(deltaX)로 바뀌어 들어온다.
      const delta = e.deltaY || e.deltaX;
      if (!delta) return;
      setTourPaused(true);
      sceneRef.current?.zoom(delta > 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, []);

  const resetView = () => {
    setTour(null);
    setLegendPick(null);
    sceneRef.current?.fitAll(FIT_WIDTH_RATIO, 0, true);
  };

  const zoomBy = (direction: 1 | -1) => {
    setTourPaused(true);
    sceneRef.current?.zoom(direction > 0 ? 1 / ZOOM_STEP : ZOOM_STEP);
  };

  const placeTooltip = () => {
    const el = tooltipRef.current;
    const stage = stageRef.current;
    if (!el || !stage) return;
    const { x, y, dragging } = pointerAt.current;
    const left = x + TOOLTIP_OFFSET.x + el.offsetWidth > stage.clientWidth ? x - TOOLTIP_OFFSET.x - el.offsetWidth : x + TOOLTIP_OFFSET.x;
    const top = y + TOOLTIP_OFFSET.y + el.offsetHeight > stage.clientHeight ? y - TOOLTIP_OFFSET.y - el.offsetHeight : y + TOOLTIP_OFFSET.y;
    el.style.transform = `translate3d(${ Math.max(0, left) }px,${ Math.max(0, top) }px,0)`;
    el.style.visibility = dragging ? 'hidden' : 'visible';
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    pointerAt.current = { x: event.clientX - rect.left, y: event.clientY - rect.top, dragging: event.buttons !== 0 };
    placeTooltip();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const scene = sceneRef.current;
    if (!scene || event.target !== event.currentTarget) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => scene.orbit(-ORBIT_STEP, 0),
      ArrowRight: () => scene.orbit(ORBIT_STEP, 0),
      ArrowUp: () => scene.orbit(0, -ORBIT_STEP),
      ArrowDown: () => scene.orbit(0, ORBIT_STEP),
      '+': () => scene.zoom(1 / ZOOM_STEP),
      '=': () => scene.zoom(1 / ZOOM_STEP),
      '-': () => scene.zoom(ZOOM_STEP),
      Escape: () => setTour(null),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  const counts = Object.fromEntries(TONES.map(({ tone }) => [tone, tanks.filter((t) => t.tone === tone).length])) as Record<TwinTone, number>;
  const hoveredTank = tankOf(hovered);
  const tourTanks = (tourIds ?? []).map((id) => ({ id, tank: tankOf(id) })).filter((t): t is { id: number; tank: TwinTankInput } => t.tank !== undefined);
  const segment = (active: boolean) => `h-8 rounded-md px-3 transition-colors ${ active ? 'bg-surface-inverse-bold text-content-on-inverse' : 'text-content-on-inverse-tertiary hover:text-content-on-inverse' }`;
  const glass = 'rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 backdrop-blur-sm';

  return (
    <section className={'border-t border-line-on-inverse'} aria-label={'양식장 3D 디지털 트윈'}>
      <div ref={stageRef} className={'relative h-[min(72vh,44rem)] min-h-105 overflow-hidden bg-surface-inverse-bolder'} onPointerMove={onPointerMove}>
        <div
          ref={hostRef}
          role={'application'}
          tabIndex={0}
          aria-label={'수조 3D 배치도. 방향키로 시점을 돌리고 +, - 로 확대·축소합니다.'}
          className={'absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus-ring'}
          onKeyDown={onKeyDown}
        />

        {failed && (
          <p className={'absolute inset-0 grid place-items-center p-6 text-center text-sm text-content-on-inverse-secondary'}>{'이 브라우저에서는 WebGL 을 사용할 수 없어 3D 화면을 표시할 수 없습니다.'}</p>
        )}

        {!failed && !touring && (
          <ul className={`absolute top-4 left-4 flex flex-wrap gap-1 p-1 text-xs font-medium ${ glass }`} aria-label={'상태별로 보기'}>
            {TONES.map(({ tone, label, dot }) => (
              <li key={tone}>
                <button type={'button'} aria-pressed={legendPick === tone} onClick={() => setLegendPick((prev) => (prev === tone ? null : tone))} className={`inline-flex items-center gap-1.5 ${ segment(legendPick === tone) }`}>
                  <span className={`size-2 rounded-full ${ dot }`} aria-hidden={true} />
                  {`${ label } ${ counts[tone] }`}
                </button>
              </li>
            ))}
          </ul>
        )}

        {!failed && (
          <div className={`absolute top-4 right-4 flex items-center gap-1 p-1 text-xs font-medium ${ glass }`}>
            {!touring && (
              <>
                <button type={'button'} aria-pressed={lens === 'status'} onClick={() => setLens('status')} className={segment(lens === 'status')}>{'전체'}</button>
                <button type={'button'} aria-pressed={lens === 'alarm'} onClick={() => setLens('alarm')} className={segment(lens === 'alarm')}>{'알림'}</button>
                <span className={'mx-1 h-5 w-px bg-line-on-inverse'} aria-hidden={true} />
              </>
            )}
            <button type={'button'} aria-pressed={touring} onClick={() => (touring ? setTour(null) : startTour())} className={segment(touring)}>{'자동 순회'}</button>
          </div>
        )}

        {tourTanks.map(({ id, tank }) => (
          <div
            key={id}
            ref={(el) => {
              if (el) tourCards.current.set(id, el);
              else tourCards.current.delete(id);
            }}
            style={{ visibility: 'hidden' }}
            className={`pointer-events-none absolute top-0 left-0 min-w-40 px-3 py-2 text-sm ${ glass }`}
          >
            <p className={'flex items-center gap-2 font-semibold'}>
              <span className={`size-2 rounded-full ${ toneOf(tank.tone).dot }`} aria-hidden={true} />
              {`${ tank.name } · ${ toneOf(tank.tone).label }`}
            </p>
            {tank.issues.map((issue) => <p key={issue} className={'text-xs text-content-on-inverse-secondary'}>{issue}</p>)}
          </div>
        ))}

        {tour && (
          <div className={`absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 p-1 text-xs ${ glass }`}>
            <button type={'button'} onClick={() => moveTour(-1)} className={segment(false)} aria-label={'이전 수조'}>
              <SkipBack className={'size-3.5'} aria-hidden={true} />
            </button>
            <button type={'button'} onClick={() => setTourPaused((on) => !on)} className={segment(false)} aria-label={tourPaused ? '순회 계속' : '순회 일시정지'}>
              {tourPaused ? <Play className={'size-3.5'} aria-hidden={true} /> : <Pause className={'size-3.5'} aria-hidden={true} />}
            </button>
            <span className={'px-2 font-semibold tabular-nums'}>{`${ tourTanks.map((t) => t.tank.name).join(' · ') } (${ tour.index + 1 }/${ tour.stops.length })`}</span>
            <button type={'button'} onClick={() => moveTour(1)} className={segment(false)} aria-label={'다음 수조'}>
              <SkipForward className={'size-3.5'} aria-hidden={true} />
            </button>
          </div>
        )}

        {!failed && <ViewControls onReset={resetView} onZoom={zoomBy} resetLabel={'시점 초기화'} className={'absolute right-4 bottom-4'} />}

        {hoveredTank && (
          <div
            ref={(el) => {
              tooltipRef.current = el;
              placeTooltip();
            }}
            role={'presentation'}
            style={{ visibility: 'hidden' }}
            className={`pointer-events-none absolute top-0 left-0 z-10 min-w-40 px-3 py-2 text-[13px] ${ glass }`}
          >
            <p className={'flex items-center gap-2 font-semibold'}>
              <span className={`size-2 rounded-full ${ toneOf(hoveredTank.tone).dot }`} aria-hidden={true} />
              {`${ hoveredTank.name } · ${ toneOf(hoveredTank.tone).label }`}
            </p>
            {hoveredTank.issues.map((issue) => <p key={issue} className={'text-xs text-content-on-inverse-secondary'}>{issue}</p>)}
          </div>
        )}
      </div>
    </section>
  );
}
