export class DeckEffects {
  readonly input: BiquadFilterNode;
  readonly filterLow: BiquadFilterNode;
  readonly echo: DelayNode;
  readonly echoGain: GainNode;
  readonly reverbGain: GainNode;

  constructor(private ctx: AudioContext, output: AudioNode) {
    this.input = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 10, Q: 0 });
    this.filterLow = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 22000, Q: 0 });
    this.input.connect(this.filterLow).connect(output);
    this.echo = ctx.createDelay(3);
    this.echo.delayTime.value = .25;
    this.echoGain = new GainNode(ctx, { gain: 0 });
    const feedback = new GainNode(ctx, { gain: .38 });
    this.filterLow.connect(this.echoGain).connect(this.echo);
    this.echo.connect(feedback).connect(this.echo);
    this.echo.connect(output);

    const reverb = ctx.createConvolver();
    const impulse = ctx.createBuffer(2, Math.floor(1.4 * ctx.sampleRate), ctx.sampleRate);
    let seed = 15;
    for (let ch = 0; ch < 2; ch++) {
      const samples = impulse.getChannelData(ch);
      for (let i = 0; i < samples.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[i] = (seed / 2147483648 - 1) * (1 - i / samples.length) ** 3;
      }
    }
    reverb.buffer = impulse;
    this.reverbGain = new GainNode(ctx, { gain: 0 });
    this.filterLow.connect(this.reverbGain).connect(reverb).connect(output);
  }

  setFilter(amount: number) {
    this.filterLow.frequency.setTargetAtTime(22000 * (150 / 22000) ** Math.max(0, -amount), this.ctx.currentTime, .02);
    this.input.frequency.setTargetAtTime(10 * (6000 / 10) ** Math.max(0, amount), this.ctx.currentTime, .02);
  }

  setEcho(amount: number, seconds: number) {
    this.echo.delayTime.setTargetAtTime(Math.min(2.8, Math.max(.025, seconds)), this.ctx.currentTime, .035);
    this.echoGain.gain.setTargetAtTime(amount * .55, this.ctx.currentTime, .025);
  }

  setReverb(amount: number) {
    this.reverbGain.gain.setTargetAtTime(amount * .48, this.ctx.currentTime, .025);
  }
}
