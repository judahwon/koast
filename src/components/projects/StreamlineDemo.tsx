import { useEffect, useRef, useState } from 'react';
import { Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { Stroke, Style } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { fromLonLat, transformExtent } from 'ol/proj';

import WebGLStreamlineLayer from '@/vendor/webgl-streamline-layer/WebglStreamlineLayer';

interface Props {
  base: string;
}

type Status = 'loading' | 'ready' | 'unsupported' | 'error';

const DATA_EXTENT = [117.5783, 24.0771, 142.232, 52.73];
const HOME_CENTER = fromLonLat([128.2, 35.6]);
const HOME_ZOOM = 6.4;

const isSupported = () => typeof DecompressionStream !== 'undefined' && !!document.createElement('canvas').getContext('webgl2');

export default function StreamlineDemo({ base }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const layerRef = useRef<WebGLStreamlineLayer | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [playing, setPlaying] = useState(true);
  const [colored, setColored] = useState(false);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    if (!isSupported()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 기능 검사는 마운트 후에만 할 수 있다.
      setStatus('unsupported');
      return;
    }

    const coastColor = getComputedStyle(document.documentElement).getPropertyValue('--content-on-inverse-tertiary').trim();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const coastline = new VectorLayer({
      source: new VectorSource({
        url: `${ base }/demo/common/coastline.json`,
        format: new GeoJSON({ featureProjection: 'EPSG:3857' }),
      }),
      style: new Style({ stroke: new Stroke({ color: coastColor, width: 1 }) }),
      zIndex: 1,
    });

    const streamline = new WebGLStreamlineLayer({
      zIndex: 2,
      animate: true,
      extent: DATA_EXTENT,
      dataResolution: [3000, 3000],
      url: [`${ base }/demo/streamline/u.gzip`, `${ base }/demo/streamline/v.gzip`],
      role: 'presentation',
    });

    const map = new OlMap({
      target,
      layers: [coastline, streamline],
      controls: [],
      // 페이지 스크롤을 지도가 가로채지 않도록 휠 줌은 끄고 버튼으로만 줌한다.
      interactions: defaultInteractions({ mouseWheelZoom: false }),
      view: new View({
        center: HOME_CENTER,
        zoom: HOME_ZOOM,
        minZoom: 5,
        maxZoom: 10,
        extent: transformExtent(DATA_EXTENT, 'EPSG:4326', 'EPSG:3857'),
        constrainOnlyCenter: true,
      }),
    });

    mapRef.current = map;
    layerRef.current = streamline;

    if (reduceMotion) {
      streamline.setAnimate(false);
      setPlaying(false);
    }

    // 레이어가 로드 완료 이벤트를 주지 않아 uvData 가 채워지는 시점을 직접 확인한다.
    const startedAt = performance.now();
    const poll = window.setInterval(() => {
      if (streamline.uvData.length > 0) {
        setStatus('ready');
        window.clearInterval(poll);
      } else if (performance.now() - startedAt > 30000) {
        setStatus('error');
        window.clearInterval(poll);
      }
    }, 200);

    return () => {
      window.clearInterval(poll);
      streamline.dispose();
      map.setTarget(undefined);
      map.dispose();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [base]);

  const togglePlay = () => {
    const next = !playing;
    layerRef.current?.setAnimate(next);
    setPlaying(next);
  };

  const toggleColor = () => {
    const next = !colored;
    if (layerRef.current) layerRef.current.isColor = next;
    setColored(next);
  };

  const zoomBy = (delta: number) => {
    const view = mapRef.current?.getView();
    view?.animate({ zoom: (view.getZoom() ?? HOME_ZOOM) + delta, duration: 250 });
  };

  const resetView = () => {
    mapRef.current?.getView().animate({ center: HOME_CENTER, zoom: HOME_ZOOM, duration: 400 });
  };

  const buttonClass = 'inline-flex size-10 items-center justify-center rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 text-content-on-inverse backdrop-blur-sm transition-colors hover:bg-surface-inverse-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring';

  return (
    <div className={'relative isolate h-[min(72vh,45rem)] min-h-105 overflow-hidden rounded-2xl bg-surface-inverse-bolder'}>
      <div ref={targetRef} className={'absolute inset-0'} aria-label={'한반도 주변 해역 표층 유속 흐름선 지도. 드래그해서 이동할 수 있습니다.'} role={'application'} />

      {status !== 'ready' && (
        <div className={'pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center'}>
          <p className={'rounded-lg bg-surface-inverse-bold/80 px-4 py-3 text-sm text-content-on-inverse-secondary backdrop-blur-sm'} role={'status'}>
            {status === 'loading' && '유속 예측자료를 불러오는 중입니다 (약 2.8MB)'}
            {status === 'unsupported' && '이 브라우저는 WebGL2 또는 압축 해제 기능을 지원하지 않아 데모를 표시할 수 없습니다.'}
            {status === 'error' && '유속 자료를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.'}
          </p>
        </div>
      )}

      <div className={'absolute top-4 left-4 flex gap-2'}>
        <button type={'button'} onClick={togglePlay} className={buttonClass} aria-label={playing ? '애니메이션 일시정지' : '애니메이션 재생'} disabled={status !== 'ready'}>
          {playing ? <Pause className={'size-4'} aria-hidden={true} /> : <Play className={'size-4'} aria-hidden={true} />}
        </button>
        <button type={'button'} onClick={toggleColor} aria-pressed={colored} disabled={status !== 'ready'} className={`inline-flex h-10 items-center rounded-lg border px-3.5 text-sm font-medium backdrop-blur-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring ${ colored ? 'border-transparent bg-interactive-primary text-content-interactive-inverse' : 'border-line-on-inverse bg-surface-inverse-bold/80 text-content-on-inverse hover:bg-surface-inverse-bold' }`}>
          {'유속 강조'}
        </button>
      </div>

      <div className={'absolute right-4 bottom-4 flex flex-col gap-2'}>
        <button type={'button'} onClick={() => zoomBy(1)} className={buttonClass} aria-label={'확대'}>
          <Plus className={'size-4'} aria-hidden={true} />
        </button>
        <button type={'button'} onClick={() => zoomBy(-1)} className={buttonClass} aria-label={'축소'}>
          <Minus className={'size-4'} aria-hidden={true} />
        </button>
        <button type={'button'} onClick={resetView} className={buttonClass} aria-label={'지도 위치 초기화'} title={'지도 위치 초기화'}>
          <RotateCcw className={'size-4'} aria-hidden={true} />
        </button>
      </div>
    </div>
  );
}
