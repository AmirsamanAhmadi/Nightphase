import { useEffect, useState, type ReactNode } from 'react';
import { useAppStore } from '../state/store';
import { formatCamelot } from '../lib/analysis/camelot';
import type { CamelotKey } from '../lib/analysis/types';



/* Sunset Desktop chrome. Nav is a tiny hash router (no dependency): #/ mix, #/library. */

export type Screen = 'mix' | 'library';

export function useHashScreen(): Screen {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  if (hash.startsWith('#/library')) return 'library';
  return 'mix';
}

const HREFS: Record<Screen, string> = { mix: '#/', library: '#/library' };

export function Lcd({ label, value, live = false, className = '' }: { label?: string; value: string; live?: boolean; className?: string }) {
  return (
    <div className={`lcd-display flex items-center gap-2 px-2 py-0.5 font-label text-[11px] font-bold text-onyx ${className}`}>
      {label && <span className="uppercase opacity-50">{label}</span>}
      <span className={live ? 'lcd-live' : ''}>{value}</span>
    </div>
  );
}

export function KeyBadge({ camelot, tint }: { camelot: CamelotKey | null; tint: 'peach' | 'magenta' | 'lavender' }) {
  const cls = tint === 'magenta' ? 'bg-magenta text-white' : tint === 'lavender' ? 'bg-lavender text-onyx' : 'bg-peach text-onyx';
  return <span className={`${cls} inline-block px-1.5 py-0.5 font-label text-[10px] font-bold`}>{formatCamelot(camelot) || '—'}</span>;
}

export function EnergyMeter({ energy }: { energy: number }) {
  const level = Math.round(Math.min(1, Math.max(0, energy)) * 5);
  return (
    <span className="inline-flex items-center gap-0.5">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className={`inline-block h-2.5 w-1 ${i < level ? 'bg-magenta' : 'bg-onyx/10'}`}></span>
      ))}
    </span>
  );
}

export function Window({
  title,
  variant = 'active',
  icon,
  statusLeft,
  statusRight,
  children,
  className = '',
  docked = false,
}: {
  title: string;
  variant?: 'active' | 'secondary' | 'inactive';
  icon?: string;
  statusLeft?: string;
  statusRight?: ReactNode;
  children: ReactNode;
  className?: string;
  docked?: boolean;
}) {
  return (
    <div className={`window-chrome ${docked ? 'panel-docked' : ''} ${className}`}>
      <div className="title-bar mb-1 flex items-center justify-between px-2 py-1" data-variant={variant}>
        <span className="title-text flex items-center gap-1 font-label text-[11px] tracking-wider uppercase">
          {icon && <span className="material-symbols-outlined text-[11px]">{icon}</span>}
          {title}
        </span>

      </div>
      {children}
      {(statusLeft || statusRight) && (
        <div className="mt-1 flex items-center justify-between gap-2 border-t border-bevel-shadow bg-cream p-1">
          <span className="font-label text-[10px] tracking-tighter uppercase opacity-70">{statusLeft}</span>
          {statusRight}
        </div>
      )}
    </div>
  );
}

/** Live master readouts: the active (or only) deck's effective BPM + key. */
function useMasterReadout(): { bpm: string; camelot: string } {
  const [out, setOut] = useState({ bpm: '—', camelot: '—' });
  useEffect(() => {
    const id = setInterval(() => {
      const { engine, analyses, autodjSnap } = useAppStore.getState();
      if (!engine) return;
      const activeId = autodjSnap?.activeDeck ?? (engine.deckB.isPlaying && !engine.deckA.isPlaying ? 'B' : 'A');
      const deck = engine.deck(activeId);
      const a = deck.loaded ? analyses[deck.loaded.fileKey] : null;
      if (!a?.bpm) {
        setOut({ bpm: '—', camelot: '—' });
        return;
      }
      const rate = deck.timeline.rateAt((deck.stretch.context as AudioContext).currentTime) || 1;
      setOut({ bpm: (a.bpm * rate).toFixed(1), camelot: formatCamelot(a.camelot) || '—' });
    }, 250);
    return () => clearInterval(id);
  }, []);
  return out;
}

export function Desktop({ screen, children }: { screen: Screen; children: ReactNode }) {
  const master = useMasterReadout();
  return (
    <div className="min-h-screen">
      <header className="studio-header">
        <a href="#/" aria-label="Nightphase home" className="studio-brand">
          <span className="studio-mark material-symbols-outlined" aria-hidden="true">graphic_eq</span>
          <span>Night<span className="text-cyan-300">phase</span></span>
        </a>
        <nav aria-label="Studio" className="studio-nav">
          <a href={HREFS.mix} aria-current={screen === 'mix' ? 'page' : undefined}>Mixer</a>
          <a href={HREFS.library} aria-current={screen === 'library' ? 'page' : undefined}>Library</a>
        </nav>
        <div className="studio-readouts">
          <Lcd label="BPM" value={master.bpm} live />
          <Lcd label="KEY" value={master.camelot} />
        </div>
      </header>
      <main className="studio-main">
        <h1 className="studio-heading">{screen === 'mix' ? 'Mix Studio' : 'Music Library'}</h1>
        {children}
      </main>
    </div>
  );
}