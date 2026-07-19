import {
  BRUSH_COLORS,
  BRUSH_SIZES,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type BrushTool,
  type FillAction,
  type StrokeMove,
  type StrokeStart,
} from '@shared/types';

export interface DrawCallbacks {
  onStrokeStart: (stroke: StrokeStart) => void;
  onStrokeMove: (point: StrokeMove) => void;
  onStrokeEnd: () => void;
  onFill: (fill: FillAction) => void;
  onClear: () => void;
  onUndo: () => void;
}

interface Snapshot {
  data: ImageData;
}

export class DrawingCanvas {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private overlay: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private tool: BrushTool = 'pen';
  private color = BRUSH_COLORS[0];
  private size = BRUSH_SIZES[1];
  private drawing = false;
  private enabled = false;
  private lastX = 0;
  private lastY = 0;
  private history: Snapshot[] = [];
  private maxHistory = 30;
  private callbacks: DrawCallbacks;
  private container: HTMLElement;

  constructor(container: HTMLElement, callbacks: DrawCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_WIDTH;
    this.canvas.height = CANVAS_HEIGHT;
    this.canvas.className = 'draw-canvas';
    this.canvas.setAttribute('aria-label', 'Drawing canvas');

    this.overlay = document.createElement('canvas');
    this.overlay.width = CANVAS_WIDTH;
    this.overlay.height = CANVAS_HEIGHT;
    this.overlay.className = 'draw-overlay';

    const wrap = document.createElement('div');
    wrap.className = 'canvas-wrap';
    wrap.append(this.canvas, this.overlay);
    container.append(wrap);

    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.overlayCtx = this.overlay.getContext('2d')!;
    this.resetWhite();

    this.overlay.addEventListener('pointerdown', this.onPointerDown);
    this.overlay.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.overlay.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.overlay.style.cursor = enabled ? 'crosshair' : 'default';
    this.overlay.style.pointerEvents = enabled ? 'auto' : 'none';
  }

  setTool(tool: BrushTool): void {
    this.tool = tool;
  }

  setColor(color: string): void {
    this.color = color;
  }

  setSize(size: number): void {
    this.size = size;
  }

  getTool(): BrushTool {
    return this.tool;
  }

  getColor(): string {
    return this.color;
  }

  getSize(): number {
    return this.size;
  }

  clearLocal(emit = true): void {
    this.pushHistory();
    this.resetWhite();
    if (emit && this.enabled) this.callbacks.onClear();
  }

  undoLocal(emit = true): void {
    const snap = this.history.pop();
    if (!snap) {
      this.resetWhite();
    } else {
      this.ctx.putImageData(snap.data, 0, 0);
    }
    if (emit && this.enabled) this.callbacks.onUndo();
  }

  /** Remote / sync clear without pushing history twice awkwardly */
  applyClear(): void {
    this.pushHistory();
    this.resetWhite();
  }

  applyUndo(): void {
    const snap = this.history.pop();
    if (!snap) this.resetWhite();
    else this.ctx.putImageData(snap.data, 0, 0);
  }

  remoteStart(stroke: StrokeStart): void {
    this.pushHistory();
    this.lastX = stroke.x;
    this.lastY = stroke.y;
    if (stroke.tool === 'eraser') {
      this.ctx.globalCompositeOperation = 'destination-out';
      this.ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      this.ctx.globalCompositeOperation = 'source-over';
      this.ctx.strokeStyle = stroke.color;
    }
    this.ctx.lineWidth = stroke.size;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.beginPath();
    this.ctx.moveTo(stroke.x, stroke.y);
    this.ctx.lineTo(stroke.x, stroke.y);
    this.ctx.stroke();
  }

  remoteMove(point: StrokeMove): void {
    this.smoothLine(this.lastX, this.lastY, point.x, point.y);
    this.lastX = point.x;
    this.lastY = point.y;
  }

  remoteEnd(): void {
    this.ctx.globalCompositeOperation = 'source-over';
  }

  remoteFill(fill: FillAction): void {
    this.pushHistory();
    this.floodFill(Math.floor(fill.x), Math.floor(fill.y), fill.color);
  }

  private resetWhite(): void {
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  private pushHistory(): void {
    try {
      const data = this.ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      this.history.push({ data });
      if (this.history.length > this.maxHistory) this.history.shift();
    } catch {
      /* ignore */
    }
  }

  private toCanvasCoords(e: PointerEvent): { x: number; y: number } {
    const rect = this.overlay.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
    return {
      x: Math.max(0, Math.min(CANVAS_WIDTH, x)),
      y: Math.max(0, Math.min(CANVAS_HEIGHT, y)),
    };
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    e.preventDefault();
    this.overlay.setPointerCapture(e.pointerId);
    const { x, y } = this.toCanvasCoords(e);

    if (this.tool === 'fill') {
      this.pushHistory();
      this.floodFill(Math.floor(x), Math.floor(y), this.color);
      this.callbacks.onFill({ x, y, color: this.color });
      return;
    }

    this.drawing = true;
    this.pushHistory();
    this.lastX = x;
    this.lastY = y;

    if (this.tool === 'eraser') {
      this.ctx.globalCompositeOperation = 'destination-out';
      this.ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      this.ctx.globalCompositeOperation = 'source-over';
      this.ctx.strokeStyle = this.color;
    }
    this.ctx.lineWidth = this.size;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.beginPath();
    this.ctx.moveTo(x, y);
    this.ctx.lineTo(x, y);
    this.ctx.stroke();

    this.callbacks.onStrokeStart({
      tool: this.tool,
      color: this.color,
      size: this.size,
      x,
      y,
    });
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled || !this.drawing) return;
    const { x, y } = this.toCanvasCoords(e);
    this.smoothLine(this.lastX, this.lastY, x, y);
    this.lastX = x;
    this.lastY = y;
    this.callbacks.onStrokeMove({ x, y });
  };

  private onPointerUp = (): void => {
    if (!this.drawing) return;
    this.drawing = false;
    this.ctx.globalCompositeOperation = 'source-over';
    this.callbacks.onStrokeEnd();
  };

  private smoothLine(x0: number, y0: number, x1: number, y1: number): void {
    const midX = (x0 + x1) / 2;
    const midY = (y0 + y1) / 2;
    this.ctx.beginPath();
    this.ctx.moveTo(x0, y0);
    this.ctx.quadraticCurveTo(x0, y0, midX, midY);
    this.ctx.stroke();
    this.ctx.beginPath();
    this.ctx.moveTo(midX, midY);
    this.ctx.lineTo(x1, y1);
    this.ctx.stroke();
  }

  private floodFill(sx: number, sy: number, fillColor: string): void {
    const w = CANVAS_WIDTH;
    const h = CANVAS_HEIGHT;
    const image = this.ctx.getImageData(0, 0, w, h);
    const data = image.data;
    const target = this.colorAt(data, sx, sy, w);
    const fill = this.hexToRgba(fillColor);
    if (this.colorsMatch(target, fill)) return;

    const stack: number[] = [sx, sy];
    const visited = new Uint8Array(w * h);

    while (stack.length) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const idx = y * w + x;
      if (visited[idx]) continue;
      if (!this.colorsMatch(this.colorAt(data, x, y, w), target)) continue;
      visited[idx] = 1;
      const i = idx * 4;
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = 255;
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }
    this.ctx.putImageData(image, 0, 0);
  }

  private colorAt(data: Uint8ClampedArray, x: number, y: number, w: number): [number, number, number, number] {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  }

  private colorsMatch(a: number[], b: number[]): boolean {
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
  }

  private hexToRgba(hex: string): [number, number, number, number] {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }

  destroy(): void {
    this.overlay.removeEventListener('pointerdown', this.onPointerDown);
    this.overlay.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.container.innerHTML = '';
  }
}
