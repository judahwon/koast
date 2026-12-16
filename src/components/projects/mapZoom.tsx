import { type RefObject } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type OlMap from 'ol/Map';

// 페이지 스크롤은 그대로 두고 Shift 를 누른 휠만 지도 줌으로 쓴다.
export const bindShiftWheelZoom = (map: OlMap) => {
  const viewport = map.getViewport();
  let targetZoom: number | undefined;
  const onWheel = (e: WheelEvent) => {
    if (!e.shiftKey) return;
    e.preventDefault();
    // 브라우저에 따라 Shift+휠이 가로 스크롤(deltaX)로 바뀌어 들어온다.
    const delta = e.deltaY || e.deltaX;
    const view = map.getView();
    const zoom = view.getZoom();
    if (!delta || zoom === undefined) return;
    const base = view.getAnimating() && targetZoom !== undefined ? targetZoom : zoom;
    const step = Math.max(-0.6, Math.min(0.6, -delta * 0.004));
    targetZoom = view.getConstrainedZoom(base + step);
    view.cancelAnimations();
    view.animate({ zoom: targetZoom, anchor: map.getCoordinateFromPixel(map.getEventPixel(e)), duration: 160 });
  };
  viewport?.addEventListener('wheel', onWheel, { passive: false });
  return () => viewport?.removeEventListener('wheel', onWheel);
};

type ViewControlsProps = {
  onReset: () => void;
  onZoom: (direction: 1 | -1) => void;
  resetLabel?: string;
  className?: string;
};

export function ViewControls({ onReset, onZoom, resetLabel = '지도 위치 초기화', className = '' }: ViewControlsProps) {
  const button = 'inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-line-on-inverse bg-surface-inverse-bold/80 text-content-on-inverse backdrop-blur-sm transition-colors hover:bg-surface-inverse-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-line-focus-ring';

  return (
    <div className={`pointer-events-none flex flex-col items-end gap-2 ${ className }`}>
      <div className={'pointer-events-auto flex flex-col gap-1.5'}>
        <button type={'button'} onClick={onReset} className={button} aria-label={resetLabel} title={resetLabel}>
          <RotateCcw className={'size-4'} aria-hidden={true} />
        </button>
        <button type={'button'} onClick={() => onZoom(1)} className={button} aria-label={'확대'} title={'확대'}>
          <Plus className={'size-4'} aria-hidden={true} />
        </button>
        <button type={'button'} onClick={() => onZoom(-1)} className={button} aria-label={'축소'} title={'축소'}>
          <Minus className={'size-4'} aria-hidden={true} />
        </button>
      </div>
      <p className={'rounded-md bg-surface-inverse-bold/20 px-2 py-1 text-[11px] text-content-on-inverse-secondary'}>
        <kbd className={'font-sans font-semibold text-content-on-inverse'}>{'Shift'}</kbd>
        {' + 휠로 확대·축소'}
      </p>
    </div>
  );
}

type MapControlsProps = {
  mapRef: RefObject<OlMap | null>;
  onReset: () => void;
  className?: string;
};

export function MapControls({ mapRef, onReset, className = '' }: MapControlsProps) {
  const zoomBy = (delta: number) => {
    const view = mapRef.current?.getView();
    const zoom = view?.getZoom();
    if (!view || zoom === undefined) return;
    view.animate({ zoom: view.getConstrainedZoom(zoom + delta), duration: 250 });
  };

  return <ViewControls onReset={onReset} onZoom={zoomBy} className={className} />;
}
