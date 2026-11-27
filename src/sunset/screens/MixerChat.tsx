import { useState } from 'react';

export function MixerChat({ command }: { command: (text: string) => Promise<string> }) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<{ request: string; response: string }[]>([]);
  const [busy, setBusy] = useState(false);

  async function send() {
    const request = input.trim();
    if (!request || busy) return;
    setBusy(true);
    setInput('');
    try {
      const response = await command(request);
      setMessages((items) => [...items.slice(-14), { request, response }]);
    } catch (error) {
      setMessages((items) => [...items.slice(-14), {
        request, response: error instanceof Error ? error.message : 'Could not run that mixer command.',
      }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Mixer chat" className="grid gap-2 rounded border border-current/20 p-3">
      <h3 className="font-bold">Mixer chat</h3>
      <p className="text-sm text-slate-300">Try “speed up 5%”, “play Night Drive next”, “smooth skip”, or “start recording”.</p>
      <div role="log" className="grid max-h-52 gap-2 overflow-auto text-sm">
        {messages.map(({ request, response }, index) => (
          <div key={index} className="grid gap-1 rounded bg-slate-950/60 p-2">
            <p><strong>You</strong> {request}</p>
            <p><strong className="text-cyan-300">Nightphase</strong> {response}</p>
          </div>
        ))}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <input aria-label="Mixer command" placeholder="Tell Nightphase what to change" className="studio-control min-w-48 flex-1"
          value={input} maxLength={200} disabled={busy} onChange={(event) => setInput(event.target.value)} />
        <button className="studio-control" disabled={!input.trim() || busy}>Send</button>
      </form>
    </section>
  );
}
