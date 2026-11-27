import { useEffect, useRef } from 'react';
import type { Engine } from '../../lib/engine/engine';

export function PartyView({ engine, onClose }: { engine: Engine; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    close.current?.focus();
    return () => { modal.close(); };
  }, []);

  useEffect(() => {
    const node = canvas.current;
    const paint = node?.getContext('2d');
    if (!node || !paint) return;
    const analyser = engine.ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = .82;
    engine.master.connect(analyser);
    const spectrum = new Uint8Array(analyser.frequencyBinCount);
    const signal = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const paintFrame = () => {
      frame = requestAnimationFrame(paintFrame);
      const ratio = Math.min(2, devicePixelRatio || 1);
      const width = Math.round(node.clientWidth * ratio);
      const height = Math.round(node.clientHeight * ratio);
      if (!width || !height) return;
      if (node.width !== width || node.height !== height) { node.width = width; node.height = height; }
      analyser.getByteFrequencyData(spectrum);
      analyser.getByteTimeDomainData(signal);
      paint.fillStyle = '#070b17';
      paint.fillRect(0, 0, width, height);
      const gradient = paint.createLinearGradient(0, height, 0, height * .15);
      gradient.addColorStop(0, '#5147d6');
      gradient.addColorStop(.55, '#5fd8fa');
      gradient.addColorStop(1, '#fbb580');
      paint.fillStyle = gradient;
      const bars = 64;
      const column = width / bars;
      for (let i = 0; i < bars; i++) {
        const index = Math.floor((i / bars) ** 2 * 340);
        const level = Math.max(0, (spectrum[index] - 12) / 243);
        const size = Math.max(2, level * height * .54);
        paint.fillRect(i * column + 2, height * .86 - size, Math.max(1, column - 4), size);
      }
      paint.beginPath();
      paint.lineWidth = 2 * ratio;
      paint.strokeStyle = '#f3f9ff';
      for (let i = 0; i < signal.length; i += 3) {
        const x = i / (signal.length - 1) * width;
        const y = height * .3 + (signal[i] - 128) * height / 650;
        if (!i) paint.moveTo(x, y);
        else paint.lineTo(x, y);
      }
      paint.stroke();
    };
    frame = requestAnimationFrame(paintFrame);
    return () => {
      cancelAnimationFrame(frame);
      engine.master.disconnect(analyser);
    };
  }, [engine]);

  return (
    <dialog ref={dialog} aria-label="Party mode" className="party-dialog"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="party-title">
        <h2>Party mode</h2>
        <button ref={close} type="button" className="studio-control" onClick={onClose}>Back to mixer</button>
      </div>
      <canvas ref={canvas} aria-label="Live master audio spectrum and waveform" role="img" />
    </dialog>
  );
}
