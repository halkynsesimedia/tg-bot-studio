import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import './screenshot-viewer.css';

interface Screenshot {
  id: string;
  title: string;
}

interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

type View = Point & { scale: number };
const origin: Point = { x: 0, y: 0 };
const fitView: View = { ...origin, scale: 1 };
const zoomStep = 1.5;

export function screenshotUrl(id: string, preview = false) {
  const file = (preview ? 'preview/' : '') + id + '.webp';
  return import.meta.env.BASE_URL + 'screens/' + file;
}

const ScreenshotContext = createContext<(image: Screenshot) => void>(() => {});

export function ScreenshotViewer({ children }: { children: ReactNode }) {
  const [image, setImage] = useState<Screenshot>();
  return (
    <ScreenshotContext.Provider value={setImage}>
      {children}
      {image && <ImageDialog image={image} onClose={() => setImage(undefined)} />}
    </ScreenshotContext.Provider>
  );
}

export function ScreenshotButton({
  image,
  className,
  preview = false,
}: {
  image: Screenshot;
  className?: string;
  preview?: boolean;
}) {
  const open = useContext(ScreenshotContext);
  return (
    <button
      type="button"
      className={['screenshot-trigger', className].filter(Boolean).join(' ')}
      aria-label={'Open screenshot of ' + image.title}
      aria-haspopup="dialog"
      onClick={() => open(image)}
    >
      <img src={screenshotUrl(image.id, preview)} alt="" loading="lazy" />
    </button>
  );
}

function midpoint(first: Point, second: Point): Point {
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}

function distance(first: Point, second: Point) {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(min, value), max);
}

function ImageDialog({ image, onClose }: { image: Screenshot; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const fullImage = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const titleId = useId();
  const helpId = useId();
  const [frame, setFrame] = useState<Size>();
  const [natural, setNatural] = useState<Size>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [view, setView] = useState(fitView);
  const fit =
    frame && natural ? Math.min(1, frame.width / natural.width, frame.height / natural.height) : 0;
  const maxScale = fit ? Math.max(4, 2 / fit) : 1;

  useEffect(() => {
    const modal = dialog.current!;
    const container = viewport.current!;
    const imageElement = fullImage.current!;
    let mounted = true;
    modal.showModal();
    const resize = new ResizeObserver(([entry]) => {
      setFrame({ width: entry.contentRect.width, height: entry.contentRect.height });
      setView(fitView);
    });
    resize.observe(container);
    void imageElement.decode().then(
      () => {
        if (mounted) {
          setNatural({ width: imageElement.naturalWidth, height: imageElement.naturalHeight });
        }
      },
      () => {
        if (mounted) setLoadFailed(true);
      },
    );
    return () => {
      mounted = false;
      resize.disconnect();
      modal.close();
    };
  }, []);

  const changeView = useCallback(
    (factor: number, anchor = origin, delta = origin) => {
      if (!frame || !natural || !fit) return;
      setView((current) => {
        const next = scaleAround(current, factor, anchor, maxScale);
        return constrain(
          { ...next, x: next.x + delta.x, y: next.y + delta.y },
          frame,
          natural,
          fit,
        );
      });
    },
    [fit, frame, maxScale, natural],
  );

  useEffect(() => {
    const container = viewport.current!;
    function handleWheel(event: WheelEvent) {
      if (event.deltaY === 0 && event.deltaX === 0) return;
      event.preventDefault();
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? container.clientHeight
            : 1;
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        changeView(1, origin, { x: -(event.deltaX || event.deltaY) * unit, y: 0 });
        return;
      }
      const bounds = container.getBoundingClientRect();
      const anchor = {
        x: event.clientX - bounds.left - bounds.width / 2,
        y: event.clientY - bounds.top - bounds.height / 2,
      };
      const factor = Math.exp(clamp(-event.deltaY * unit * 0.002, -1, 1));
      changeView(factor, anchor);
    }
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [changeView]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointers.current.size === 2 || !fit) return;
    if (event.pointerType === 'mouse') event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
    const next = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, next);
    if (!other) {
      changeView(1, origin, { x: next.x - previous.x, y: next.y - previous.y });
      return;
    }
    const start = midpoint(previous, other);
    const end = midpoint(next, other);
    const bounds = event.currentTarget.getBoundingClientRect();
    changeView(
      distance(next, other) / Math.max(1, distance(previous, other)),
      { x: start.x - bounds.left - bounds.width / 2, y: start.y - bounds.top - bounds.height / 2 },
      { x: end.x - start.x, y: end.y - start.y },
    );
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const pan = {
      ArrowLeft: { x: 60, y: 0 },
      ArrowRight: { x: -60, y: 0 },
      ArrowUp: { x: 0, y: 60 },
      ArrowDown: { x: 0, y: -60 },
    };
    if (event.key in pan) {
      changeView(1, origin, pan[event.key as keyof typeof pan]);
    } else if (event.key === '+' || event.key === '=') {
      changeView(zoomStep);
    } else if (event.key === '-') {
      changeView(1 / zoomStep);
    } else if (event.key === '0') {
      setView(fitView);
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    <dialog
      ref={dialog}
      className="image-viewer"
      aria-labelledby={titleId}
      aria-describedby={helpId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <header className="image-viewer-header">
        <h2 id={titleId}>{image.title}</h2>
        <button
          type="button"
          aria-label="Close screenshot"
          autoFocus
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
      </header>
      <div
        ref={viewport}
        className="image-viewer-viewport"
        tabIndex={0}
        role="group"
        aria-label="Screenshot canvas"
        data-zoomed={view.scale > 1}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={handleKey}
      >
        {!natural && (
          <p role="status">
            {loadFailed ? 'The screenshot could not load.' : 'Loading screenshot…'}
          </p>
        )}
        <img
          ref={fullImage}
          src={screenshotUrl(image.id)}
          alt={image.title}
          draggable={false}
          style={{
            visibility: fit ? 'visible' : 'hidden',
            width: (natural?.width ?? 0) * fit,
            height: (natural?.height ?? 0) * fit,
            transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
        />
      </div>
      <div className="image-viewer-footer">
        <div className="image-tools">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={!fit || view.scale === 1}
            onClick={() => changeView(1 / zoomStep)}
          >
            −
          </button>
          <output aria-label="Zoom">{fit ? Math.round(fit * view.scale * 100) + '%' : '–'}</output>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={!fit || view.scale === maxScale}
            onClick={() => changeView(zoomStep)}
          >
            +
          </button>
          <button type="button" disabled={!fit} onClick={() => setView(fitView)}>
            Fit
          </button>
          <button type="button" disabled={!fit} onClick={() => changeView(1 / (fit * view.scale))}>
            Actual size
          </button>
        </div>
        <p id={helpId}>Scroll or pinch to zoom. Drag or use arrow keys to pan.</p>
      </div>
    </dialog>
  );
}

function scaleAround(view: View, factor: number, anchor: Point, maxScale: number): View {
  const scale = clamp(view.scale * factor, 1, maxScale);
  const ratio = scale / view.scale;
  return {
    scale,
    x: anchor.x + (view.x - anchor.x) * ratio,
    y: anchor.y + (view.y - anchor.y) * ratio,
  };
}

function constrain(view: View, frame: Size, natural: Size, fit: number): View {
  const scale = view.scale * fit;
  const limitX = Math.max(0, (natural.width * scale - frame.width) / 2);
  const limitY = Math.max(0, (natural.height * scale - frame.height) / 2);
  return { ...view, x: clamp(view.x, -limitX, limitX), y: clamp(view.y, -limitY, limitY) };
}
