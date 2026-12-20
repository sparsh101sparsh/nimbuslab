import { useEffect, useRef } from 'react';

const GLYPHS = '·:+*#01';

/**
 * Subtle ambient ASCII telemetry field rendered behind the obsidian gradient scrim,
 * matching the visual atmosphere of https://sparsh.is-a.dev/.
 */
export function AmbientGrid() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    const cell = 22;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = '12px "JetBrains Mono", monospace';
    };

    resize();
    window.addEventListener('resize', resize);

    let tick = 0;
    const draw = () => {
      tick += 0.009;
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, width, height);

      const cols = Math.ceil(width / cell);
      const rows = Math.ceil(height / cell);
      const startCol = Math.floor(cols * 0.32);

      for (let r = 0; r < rows; r++) {
        for (let c = startCol; c < cols; c++) {
          const nx = c / cols;
          const ny = r / rows;
          const wave =
            Math.sin(nx * 9 + tick * 1.4) * Math.cos(ny * 7 - tick * 1.1) +
            Math.sin((nx + ny) * 6 + tick * 0.8) * 0.5;
          const intensity = Math.max(0, Math.min(1, (wave + 1.5) / 3));

          if (intensity < 0.28) continue;

          const idx = Math.min(
            GLYPHS.length - 1,
            Math.floor(intensity * GLYPHS.length)
          );
          const ch = GLYPHS[idx];

          const edgeFade = Math.min(1, (nx - 0.32) / 0.35);
          if (intensity > 0.78) {
            ctx.fillStyle = `rgba(212, 138, 86, ${(0.28 * edgeFade).toFixed(3)})`;
          } else {
            ctx.fillStyle = `rgba(255, 255, 255, ${(0.14 * intensity * edgeFade).toFixed(3)})`;
          }

          ctx.fillText(ch, c * cell, r * cell + 14);
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 z-0 pointer-events-none"
      />
      <div className="gradient-overlay" aria-hidden="true" />
    </>
  );
}
