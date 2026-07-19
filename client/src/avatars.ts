/** Procedural cartoon avatar faces drawn on canvas — 12 variants. */

const PALETTES = [
  { skin: '#ffdbac', hair: '#3b2a1a', shirt: '#ef130b' },
  { skin: '#f1c27d', hair: '#1a1a1a', shirt: '#00b2ff' },
  { skin: '#e0ac69', hair: '#6b3e26', shirt: '#00cc00' },
  { skin: '#c68642', hair: '#0d0d0d', shirt: '#ffe400' },
  { skin: '#ffdbac', hair: '#d4a017', shirt: '#a300ba' },
  { skin: '#f1c27d', hair: '#8b4513', shirt: '#ff7100' },
  { skin: '#e0ac69', hair: '#2f1b0c', shirt: '#231fd3' },
  { skin: '#c68642', hair: '#4a3728', shirt: '#d37caa' },
  { skin: '#ffdbac', hair: '#ff69b4', shirt: '#00ccaa' },
  { skin: '#f1c27d', hair: '#708090', shirt: '#ff4466' },
  { skin: '#e0ac69', hair: '#228b22', shirt: '#8844ff' },
  { skin: '#c68642', hair: '#800000', shirt: '#44ddff' },
];

export function drawAvatar(canvas: HTMLCanvasElement, index: number, size = 64): void {
  const p = PALETTES[index % PALETTES.length];
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const s = size;

  // Background circle
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#222';
  ctx.lineWidth = Math.max(2, s / 24);
  ctx.stroke();

  // Shirt
  ctx.fillStyle = p.shirt;
  ctx.beginPath();
  ctx.ellipse(s / 2, s * 0.95, s * 0.38, s * 0.22, 0, Math.PI, 0, true);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = p.skin;
  ctx.beginPath();
  ctx.arc(s / 2, s * 0.42, s * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair styles vary by index
  ctx.fillStyle = p.hair;
  const style = index % 4;
  if (style === 0) {
    ctx.beginPath();
    ctx.arc(s / 2, s * 0.32, s * 0.28, Math.PI, 0);
    ctx.fill();
  } else if (style === 1) {
    ctx.beginPath();
    ctx.ellipse(s / 2, s * 0.28, s * 0.3, s * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 2) {
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(s * (0.28 + i * 0.11), s * 0.22, s * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(s * 0.22, s * 0.4);
    ctx.quadraticCurveTo(s * 0.2, s * 0.1, s / 2, s * 0.15);
    ctx.quadraticCurveTo(s * 0.8, s * 0.1, s * 0.78, s * 0.4);
    ctx.fill();
  }

  // Eyes
  ctx.fillStyle = '#222';
  const eyeY = s * 0.42;
  ctx.beginPath();
  ctx.arc(s * 0.4, eyeY, s * 0.035, 0, Math.PI * 2);
  ctx.arc(s * 0.6, eyeY, s * 0.035, 0, Math.PI * 2);
  ctx.fill();

  // Smile
  ctx.strokeStyle = '#222';
  ctx.lineWidth = Math.max(1.5, s / 32);
  ctx.beginPath();
  ctx.arc(s / 2, s * 0.48, s * 0.1, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  // Cheek blush
  ctx.fillStyle = 'rgba(255,100,120,0.35)';
  ctx.beginPath();
  ctx.ellipse(s * 0.32, s * 0.5, s * 0.04, s * 0.025, 0, 0, Math.PI * 2);
  ctx.ellipse(s * 0.68, s * 0.5, s * 0.04, s * 0.025, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function avatarDataUrl(index: number, size = 64): string {
  const c = document.createElement('canvas');
  drawAvatar(c, index, size);
  return c.toDataURL('image/png');
}

export const AVATAR_COUNT = PALETTES.length;
