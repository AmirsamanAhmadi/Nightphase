import { SamplePads } from './SamplePads';
import { DeckWorkspace } from './DeckWorkspace';
import { StudioTransport } from './StudioTransport';
import { SetExport } from '../../components/SetExport';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAppStore } from '../../state/store';
import type { EnergyDirection } from '../../lib/engine/selector';
import type { Band } from '../../lib/engine/eq';
import type { Deck } from '../../lib/engine/deck';
import type { PlayHistoryEntry } from '../../lib/library/db';
import { Window, KeyBadge } from '../chrome';
import { formatCamelot } from '../../lib/analysis/camelot';

export function Mix() {
  const { files, analyses, mixQueue: selection, updateSetQueue } = useAppStore();
  const ready = files.filter(({ fileKey }) => analyses[fileKey]).map(({ fileKey }) => fileKey);
  const queue = selection ? selection.filter((key) => ready.includes(key)) : ready;
  const [cross, setCross] = useState(50);
  const [bars, setBars] = useState(16);
  const [energy, setEnergy] = useState<EnergyDirection>(0);
  function changeCross(value: number) {
    setCross(value);
    const engine = useAppStore.getState().engine;
    engine?.deckA.setVolume(Math.cos(value * Math.PI / 200));
    engine?.deckB.setVolume(Math.sin(value * Math.PI / 200));
  }
  return (
    <StudioTransport queue={queue} onQueue={updateSetQueue} onCross={changeCross} bars={bars} energy={energy}
      render={(liveControls, setBuilder) => (
        <>
          <DeckWorkspace center={<MixerDesk cross={cross} onCross={changeCross} controls={liveControls} />} />
          <MixWorkspace
            builder={setBuilder}
            settings={<MachineParams queue={queue} bars={bars} energy={energy} onChange={(newBars, newEnergy) => {
              setBars(newBars);
              setEnergy(newEnergy);
            }} />}
            queue={<LiveQueue queue={queue} />}
            history={<TransitionHistory />} />
        </>
      )} />
  );
}

/** Two channel strips mirroring the audio graph live: the sliders move on
    their own as blend automation drives gain and EQ (same polling pattern
    as the debug UI's DeckPanel; only a grabbed slider is exempt). */
function MixerDesk({ cross, onCross, controls }: {
  cross: number; onCross: (value: number) => void; controls: ReactNode;
}) {
  const engine = useAppStore((s) => s.engine);
  const [muted, setMuted] = useState(() => engine?.monitor.gain.value === 0);
  const [masterLevel, setMasterLevel] = useState(() => Math.round((engine?.master.gain.value ?? .9) * 100));
  const automatic = useAppStore((s) => Boolean(s.autodjSnap && s.autodjSnap.state !== 'idle'));
  return (
    <Window title="Mixer" variant="secondary" icon="instant_mix" className="controller-center">
      <div className="grid grid-cols-2 gap-2 p-3">
        <ChannelStrip deckId="A" />
        <ChannelStrip deckId="B" />
      </div>
      <div className="grid grid-cols-2 gap-2 px-3" aria-label="Deck levels">
        <VuMeter deck={engine?.deckA ?? null} compact />
        <VuMeter deck={engine?.deckB ?? null} compact />
      </div>
      <div className="mixer-section">
        <label className="mixer-control-label" htmlFor="main-crossfader">Crossfader</label>
        <div className="flex items-center gap-2 text-xs">
          <span>A</span><input id="main-crossfader" aria-label="Deck crossfader" className="w-full" type="range"
            min="0" max="100" value={cross} disabled={automatic || !engine}
            onChange={(event) => onCross(Number(event.target.value))} /><span>B</span>
        </div>
        <div className="mixer-segments" aria-label="Crossfader shortcuts">
          {[[0, 'Deck A'], [50, 'Both'], [100, 'Deck B']].map(([value, label]) => (
            <button type="button" key={value} disabled={automatic || !engine}
              aria-pressed={cross === value} onClick={() => onCross(Number(value))}>{label}</button>
          ))}
        </div>
      </div>
      <div className="mixer-section">
        <label className="mixer-control-label flex items-center justify-between" htmlFor="master-level">
          <span>Master level</span><output>{masterLevel}%</output>
        </label>
        <input id="master-level" aria-label="Master level" className="w-full" type="range" min="0" max="100" value={masterLevel}
          disabled={!engine} onChange={(event) => {
            const value = Number(event.target.value);
            setMasterLevel(value);
            engine?.master.gain.setTargetAtTime(value / 100, engine.ctx.currentTime, .02);
          }} />
        <button type="button" className="studio-control text-left" disabled={!engine} aria-pressed={muted}
          onClick={() => {
            if (!engine) return;
            engine.monitor.gain.setTargetAtTime(muted ? 1 : 0, engine.ctx.currentTime, .02);
            setMuted(!muted);
          }}>{muted ? 'Unmute speakers' : 'Mute speakers'}</button>
      </div>
      {controls}
      <SamplePads />
    </Window>
  );
}

const EQ_BANDS: Band[] = ['low', 'mid', 'high'];
const EQ_MIN = -26;
const EQ_MAX = 6;

function ChannelStrip({ deckId }: { deckId: 'A' | 'B' }) {
  const engine = useAppStore((s) => s.engine);
  const deck = engine?.deck(deckId) ?? null;
  const dragging = useRef<string | null>(null);
  const [live, setLive] = useState({ title: null as string | null, playing: false, volume: 1, low: 0, mid: 0, high: 0 });

  useEffect(() => {
    const clear = () => {
      dragging.current = null;
    };
    window.addEventListener('pointerup', clear);
    window.addEventListener('pointercancel', clear);
    return () => {
      window.removeEventListener('pointerup', clear);
      window.removeEventListener('pointercancel', clear);
    };
  }, []);

  useEffect(() => {
    if (!deck) return;
    const id = setInterval(() => {
      const drag = dragging.current;
      setLive((prev) => ({
        title: deck.loaded?.title ?? null,
        playing: deck.isPlaying,
        volume: drag === 'vol' ? prev.volume : deck.gain.gain.value,
        low: drag === 'low' ? prev.low : deck.eq.getGain('low'),
        mid: drag === 'mid' ? prev.mid : deck.eq.getGain('mid'),
        high: drag === 'high' ? prev.high : deck.eq.getGain('high'),
      }));
    }, 100);
    return () => clearInterval(id);
  }, [deck]);

  const loaded = live.title !== null;

  return (
    <div className={`flex flex-col gap-1.5 bg-white/30 p-2 retro-bevel-in ${loaded ? '' : 'opacity-50'}`} data-testid={`sunset-strip-${deckId}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-label text-[10px] font-bold tracking-widest uppercase">
          DECK {deckId}
          <span className={`ml-2 inline-block h-1.5 w-1.5 rounded-full align-middle ${live.playing ? 'bg-magenta pulse-dot' : 'bg-onyx/20'}`}></span>
        </span>
        <span className="min-w-0 flex-1 truncate text-right font-label text-[9px] uppercase opacity-50">{live.title ?? 'EMPTY'}</span>
      </div>
      <StripSlider
        label="VOL"
        min={0}
        max={1}
        step={0.01}
        value={live.volume}
        display={`${Math.round(live.volume * 100)}`}
        onGrab={() => (dragging.current = 'vol')}
        onChange={(v) => {
          setLive((p) => ({ ...p, volume: v }));
          deck?.setVolume(v);
        }}
        testid={`sunset-strip-${deckId}-vol`}
      />
      {EQ_BANDS.map((band) => (
        <StripSlider
          key={band}
          label={band.toUpperCase()}
          min={EQ_MIN}
          max={EQ_MAX}
          step={0.5}
          value={live[band]}
          display={`${live[band] > 0 ? '+' : ''}${live[band].toFixed(0)}`}
          onGrab={() => (dragging.current = band)}
          onChange={(v) => {
            setLive((p) => ({ ...p, [band]: v }));
            deck?.eq.setGain(band, v);
          }}
          testid={`sunset-strip-${deckId}-${band}`}
        />
      ))}
    </div>
  );
}

function StripSlider({ label, min, max, step, value, display, onChange, onGrab, testid }: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onChange: (v: number) => void;
  onGrab: () => void;
  testid: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-8 font-label text-[9px] tracking-widest uppercase opacity-60">{label}</span>
      <input
        type="range"
        className="sunset-slider min-w-0 flex-1"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        onPointerDown={onGrab}
        onChange={(e) => onChange(Number(e.target.value))}
        data-testid={testid}
      />
      <span className="w-7 text-right font-label text-[9px] font-bold">{display}</span>
    </div>
  );
}

const workspaceTabs = [
  ['builder', 'Set Builder'],
  ['settings', 'Mix Settings'],
  ['queue', 'Live Queue'],
  ['history', 'Transition History'],
] as const;
type WorkspaceTab = typeof workspaceTabs[number][0];

function MixWorkspace(panels: Record<WorkspaceTab, ReactNode>) {
  const [active, setActive] = useState<WorkspaceTab>('builder');
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <Window title="Mix Workspace" icon="tune" className="mix-workspace mb-5">
      <div role="tablist" aria-label="Mix workspace" className="mix-tabs">
        {workspaceTabs.map(([id, label], index) => (
          <button ref={(node) => { items.current[index] = node; }} key={id} role="tab" type="button"
            id={'mix-tab-' + id} aria-controls={'mix-panel-' + id}
            aria-selected={active === id} tabIndex={active === id ? 0 : -1} onClick={() => setActive(id)}
            onKeyDown={(event) => {
              const length = workspaceTabs.length;
              let next = index;
              if (event.key === 'ArrowLeft') next = (index + length - 1) % length;
              else if (event.key === 'ArrowRight') next = (index + 1) % length;
              else if (event.key === 'Home') next = 0;
              else if (event.key === 'End') next = length - 1;
              else return;
              event.preventDefault();
              event.stopPropagation();
              setActive(workspaceTabs[next][0]);
              items.current[next]?.focus();
            }}>{label}</button>
        ))}
      </div>
      {workspaceTabs.map(([id]) => (
        <div key={id} role="tabpanel" id={'mix-panel-' + id} aria-labelledby={'mix-tab-' + id}
          hidden={active !== id} className="mix-tab-panel">
          {panels[id]}
        </div>
      ))}
    </Window>
  );
}

function LiveQueue({ queue }: { queue: string[] }) {
  const { analyses, autodj, autodjSnap } = useAppStore();
  const [time, setTime] = useState({ position: 0, until: null as number | null });
  const active = autodjSnap && autodjSnap.state !== 'idle' ? autodjSnap : null;
  const running = active !== null;
  const current = active?.currentKey ? analyses[active.currentKey] : undefined;
  const next = active?.nextKey ? analyses[active.nextKey] : undefined;
  const head = active?.nextKey ?? active?.currentKey;
  const index = head ? queue.indexOf(head) : -1;
  const rest = [...queue.slice(index + 1), ...queue.slice(0, index + 1)]
    .filter((key) => key !== active?.currentKey && key !== active?.nextKey);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      const { engine, autodjSnap: snap } = useAppStore.getState();
      if (!engine || !snap || snap.state === 'idle') return;
      setTime({
        position: Math.max(0, engine.deck(snap.activeDeck).expectedTrackTime ?? 0),
        until: snap.transitionAt !== null ? Math.max(0, snap.transitionAt - engine.ctx.currentTime) : null,
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [running]);

  return (
    <div className="grid gap-3">
      {active ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="mix-queue-card" data-testid="sunset-now-playing">
            <span className="text-xs text-slate-300">Now playing · Deck {active.activeDeck}</span>
            <strong className="truncate">{current?.tags.title ?? '—'}</strong>
            <span className="text-xs text-cyan-300">{fmt(time.position)}</span>
          </div>
          <div className="mix-queue-card" data-testid="sunset-next-pick">
            <span className="text-xs text-slate-300">{active.state === 'scheduled' ? 'Transition scheduled' : 'Up next'}</span>
            <strong className="truncate">{next?.tags.title ?? 'Choosing a track…'}</strong>
            {time.until !== null && active.transitionAt !== null && <span className="text-xs text-cyan-300" data-testid="sunset-next-mix">
              Mix in {time.until.toFixed(0)}s
            </span>}
          </div>
        </div>
      ) : <p className="text-sm text-slate-300">Start Auto-Mix from the mixer to play this set.</p>}
      {rest.length > 0 && (
        <ul className="grid gap-1">
          {rest.map((key) => {
            const track = analyses[key];
            if (!track) return null;
            return (
              <li key={key} className="mix-queue-row" data-testid="sunset-queue-row">
                <div className="min-w-0">
                  <p className="truncate font-medium">{track.tags.title}</p>
                  <p className="truncate text-xs text-slate-300">{track.tags.artist}</p>
                </div>
                <span className="whitespace-nowrap text-xs">{track.bpm?.toFixed(0) ?? '—'} BPM</span>
                <KeyBadge camelot={track.camelot} tint="lavender" />
                {active?.state === 'playing' && (
                  <button type="button" className="studio-control" aria-label={'Play ' + track.tags.title + ' next'}
                    onClick={() => autodj?.overrideNext(key)}>Play next</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!queue.length && <p className="text-sm text-slate-300">Choose tracks in Set Builder.</p>}
    </div>
  );
}

function MachineParams({ queue, bars, energy, onChange }: {
  queue: string[]; bars: number; energy: EnergyDirection; onChange: (bars: number, energy: EnergyDirection) => void;
}) {
  const { autodj } = useAppStore();
  function applySettings(newBars: number, newEnergy: EnergyDirection) {
    onChange(newBars, newEnergy);
    if (autodj) {
      autodj.transitionBars = newBars;
      autodj.energyDirection = newEnergy;
    }
  }

  const ENERGY: { label: string; value: EnergyDirection }[] = [
    { label: 'RISE', value: 1 },
    { label: 'HOLD', value: 0 },
    { label: 'COOL', value: -1 },
  ];

  return (
    <div className="grid gap-4">
      <SetExport bars={bars} energy={energy} orderedKeys={queue} />
      <div>
        <span className="mb-1.5 block font-label text-[10px] tracking-widest uppercase opacity-50">Energy Direction</span>
        <div className="grid grid-cols-3 gap-1">
          {ENERGY.map((e) => (
            <button
              key={e.label}
              onClick={() => applySettings(bars, e.value)}
              className={`cursor-pointer border-0 py-2 font-label text-[10px] font-bold ${
                energy === e.value ? 'bg-peach text-onyx retro-bevel-in' : 'bg-cream text-onyx/60 retro-bevel-out hover:bg-blush'
              }`}
              data-testid={`sunset-energy-${e.label.toLowerCase()}`}
            >
              {e.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="mb-1.5 block font-label text-[10px] tracking-widest uppercase opacity-50">Blend Max</span>
        <div className="grid grid-cols-3 gap-1">
          {([8, 16, 32] as const).map((b) => (
            <button
              key={b}
              onClick={() => applySettings(b, energy)}
              className={`cursor-pointer border-0 py-2 font-label text-[10px] font-bold ${
                bars === b ? 'bg-peach text-onyx retro-bevel-in' : 'bg-cream text-onyx/60 retro-bevel-out hover:bg-blush'
              }`}
              data-testid={`sunset-blend-${b}`}
            >
              {b}
            </button>
          ))}
        </div>
        <span className="mt-1 block text-center font-label text-[9px] tracking-widest uppercase opacity-40">
          BARS · SHAKY GRIDS BLEND SHORTER
        </span>
      </div>
    </div>
  );
}

function TransitionHistory() {
  const { history, loadHistory, toggleStar, setNote } = useAppStore();
  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  return (
    <div className="flex max-h-72 flex-col overflow-y-auto bg-white/30 p-1 retro-bevel-in">
      {history.length === 0 && (
        <span className="px-2 py-1.5 font-label text-[10px] tracking-widest uppercase opacity-40">No transitions yet.</span>
      )}
      {history.slice(0, 30).map((h, i) => (
        <HistoryRow key={h.id} entry={h} odd={i % 2 === 1} onStar={toggleStar} onNote={setNote} />
      ))}
    </div>
  );
}

function HistoryRow({ entry, odd, onStar, onNote }: {
  entry: PlayHistoryEntry;
  odd: boolean;
  onStar: (id: number) => void;
  onNote: (id: number, note: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entry.note);

  function saveNote() {
    setEditing(false);
    if (draft !== entry.note && entry.id !== undefined) onNote(entry.id, draft);
  }

  return (
    <div className={`px-2 py-1.5 ${odd ? 'bg-cream/30' : 'bg-cream/60'}`} data-testid="sunset-history-row">
      <div className="flex items-center gap-2">
        <span className="font-label text-[9px] opacity-40">{timeOf(entry.at)}</span>
        <span className="min-w-0 flex-1 truncate font-label text-[10px] font-bold" title={`${entry.from.title} → ${entry.to.title}`}>
          {entry.from.title} <span className="opacity-40">→</span> {entry.to.title}
        </span>
        <button
          className="cursor-pointer border-0 bg-transparent p-0 font-label text-[10px] opacity-50 hover:opacity-100"
          onClick={() => {
            setDraft(entry.note);
            setEditing(true);
          }}
          title="Add note"
        >
          ✎
        </button>
        <button
          className={`cursor-pointer border-0 bg-transparent p-0 text-[12px] leading-none ${entry.starred ? 'text-amber' : 'text-onyx/30 hover:text-onyx/60'}`}
          onClick={() => entry.id !== undefined && onStar(entry.id)}
          title={entry.starred ? 'Unstar' : 'Star this mix'}
          data-testid="sunset-history-star"
        >
          {entry.starred ? '★' : '☆'}
        </button>
      </div>
      <div className="flex items-center gap-2 font-label text-[9px] uppercase opacity-60">
        <span>
          {formatCamelot(entry.from.camelot) || '?'}→{formatCamelot(entry.to.camelot) || '?'}
        </span>
        <span className={entry.fallback ? '' : 'text-magenta'}>{blendLabel(entry)}</span>
        <span className="bg-onyx/10 px-1">{entry.source}</span>
      </div>
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={saveNote}
          onKeyDown={(e) => e.key === 'Enter' && saveNote()}
          placeholder="WHAT MADE IT LAND?"
          className="lcd-display mt-1 w-full px-1 py-0.5 font-label text-[10px]"
          data-testid="sunset-history-note-input"
        />
      ) : (
        entry.note && <p className="m-0 font-label text-[9px] italic opacity-60">{entry.note}</p>
      )}
    </div>
  );
}

/** Stereo VU for the playing deck: AnalyserNode pair tapped off the deck's
    gain from the UI side (post-fader, so blends visibly hand level over).
    Taps are created once per deck and NEVER disconnected (engine rule:
    analysers have no downstream and disconnecting kills audio). */
const vuTaps = new WeakMap<Deck, { l: AnalyserNode; r: AnalyserNode }>();

function tapDeck(deck: Deck): { l: AnalyserNode; r: AnalyserNode } {
  let tap = vuTaps.get(deck);
  if (!tap) {
    const ctx = deck.gain.context;
    const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    const l = new AnalyserNode(ctx, { fftSize: 1024 });
    const r = new AnalyserNode(ctx, { fftSize: 1024 });
    deck.gain.connect(split);
    split.connect(l, 0);
    split.connect(r, 1);
    tap = { l, r };
    vuTaps.set(deck, tap);
  }
  return tap;
}

const VU_SEGS = 16;
const VU_FLOOR_DB = -42;

function VuMeter({ deck, compact = false }: { deck: Deck | null; compact?: boolean }) {
  const [levels, setLevels] = useState<[number, number]>([0, 0]);

  useEffect(() => {
    if (!deck) return;
    const { l, r } = tapDeck(deck);
    const buf = new Float32Array(l.fftSize);
    const toLevel = (a: AnalyserNode) => {
      a.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-8);
      return Math.max(0, Math.min(1, 1 - db / VU_FLOOR_DB));
    };
    const id = setInterval(() => {
      const nl = toLevel(l);
      const nr = toLevel(r);
      // fast attack, slow release — classic meter ballistics
      setLevels((prev) => [
        nl > prev[0] ? nl : prev[0] * 0.7 + nl * 0.3,
        nr > prev[1] ? nr : prev[1] * 0.7 + nr * 0.3,
      ]);
    }, 80);
    return () => clearInterval(id);
  }, [deck]);

  return (
    <div className={`h-8 flex-col justify-center gap-0.5 bg-slate-950 px-1.5 retro-bevel-in ${compact ? "flex w-full" : "hidden w-40 sm:flex"}`} data-testid="sunset-vu">
      {levels.map((lvl, ch) => (
        <div key={ch} className="flex items-center gap-1">
          <span className="w-2 font-label text-[8px] text-cream/60">{ch === 0 ? 'L' : 'R'}</span>
          <div className="flex flex-1 gap-px">
            {Array.from({ length: VU_SEGS }, (_, i) => {
              const on = lvl * VU_SEGS > i;
              const cls = !on ? 'bg-white/10' : i >= VU_SEGS - 2 ? 'bg-amber' : i >= VU_SEGS - 7 ? 'bg-magenta' : 'bg-peach';
              return <span key={i} className={`h-2 flex-1 ${cls}`}></span>;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function blendLabel(entry: PlayHistoryEntry): string {
  if (entry.fallback) return `XFADE ${entry.durationSec.toFixed(0)}S`;
  const bpm = entry.from.bpm;
  if (!bpm) return `${entry.durationSec.toFixed(0)}S`;
  return `${Math.round(entry.durationSec / (4 * (60 / bpm)))} BARS`;
}

function timeOf(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
