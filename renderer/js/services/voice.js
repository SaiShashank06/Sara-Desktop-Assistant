const VoiceService = {
  audioContext: null,
  stream: null,
  source: null,
  processor: null,

  listening: false,
  transcribing: false,
  speechStarted: false,

  targetSampleRate: 16000,
  speechThreshold: 0.01,
  minSpeechMs: 450,
  silenceToFlushMs: 900,
  preRollMs: 250,
  maxPhraseMs: 15000,

  preRollChunks: [],
  phraseChunks: [],
  queue: [],
  speechMs: 0,
  silenceMs: 0,
  phraseMs: 0,

  onTranscript: null,
  onError: null,
  onStateChange: null,

  async start({ onTranscript, onError, onStateChange } = {}) {
    if (this.listening) return;

    this.onTranscript = onTranscript;
    this.onError = onError;
    this.onStateChange = onStateChange;
    this.resetCaptureState();
    this.setState('loading');

    try {
      await window.sttAPI.init();

      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();

      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      this.source = this.audioContext.createMediaStreamSource(this.stream);
      this.processor = this.audioContext.createScriptProcessor(4096, 1, 1);
      this.processor.onaudioprocess = (event) => this.capture(event);
      this.source.connect(this.processor);
      this.processor.connect(this.audioContext.destination);

      this.listening = true;
      this.setState('listening');
    } catch (error) {
      await this.stop();
      throw error;
    }
  },

  capture(event) {
    if (!this.listening) return;

    const input = event.inputBuffer.getChannelData(0);
    const output = event.outputBuffer.getChannelData(0);
    output.fill(0);

    const chunk = this.resample(input, event.inputBuffer.sampleRate || this.audioContext.sampleRate);
    const durationMs = (chunk.length / this.targetSampleRate) * 1000;
    const level = this.rms(chunk);

    if (level >= this.speechThreshold) {
      if (!this.speechStarted) {
        this.speechStarted = true;
        this.phraseChunks = [...this.preRollChunks];
        this.preRollChunks = [];
        this.speechMs = 0;
        this.silenceMs = 0;
        this.phraseMs = 0;
      }

      this.phraseChunks.push(chunk);
      this.speechMs += durationMs;
      this.phraseMs += durationMs;
      this.silenceMs = 0;
    } else if (this.speechStarted) {
      this.phraseChunks.push(chunk);
      this.silenceMs += durationMs;
      this.phraseMs += durationMs;
    } else {
      this.addPreRoll(chunk);
    }

    if (this.speechStarted && this.speechMs >= this.minSpeechMs) {
      if (this.silenceMs >= this.silenceToFlushMs || this.phraseMs >= this.maxPhraseMs) {
        this.finishPhrase();
      }
    }
  },

  addPreRoll(chunk) {
    this.preRollChunks.push(chunk);
    const maxSamples = Math.floor(this.targetSampleRate * (this.preRollMs / 1000));
    let totalSamples = this.preRollChunks.reduce((total, item) => total + item.length, 0);

    while (totalSamples > maxSamples && this.preRollChunks.length > 1) {
      totalSamples -= this.preRollChunks.shift().length;
    }
  },

  finishPhrase() {
    if (!this.phraseChunks.length) {
      this.resetPhraseState();
      return;
    }

    const audio = this.prepareAudio(this.mergeChunks(this.phraseChunks));
    this.resetPhraseState();

    if (audio.length < this.targetSampleRate * 0.35 || this.rms(audio) < this.speechThreshold) {
      return;
    }

    this.queue.push(audio);
    this.processQueue();
  },

  async processQueue() {
    if (this.transcribing || this.queue.length === 0) return;

    this.transcribing = true;
    this.setState('transcribing');

    while (this.queue.length > 0) {
      const audio = this.queue.shift();

      try {
        const text = await window.sttAPI.transcribe(Array.from(audio));
        const cleanText = this.cleanTranscript(text);
        if (cleanText && this.onTranscript) this.onTranscript(cleanText);
      } catch (error) {
        this.reportError(error);
      }
    }

    this.transcribing = false;
    if (this.listening) this.setState('listening');
  },

  prepareAudio(audio) {
    const trimmed = this.trimSilence(audio, this.speechThreshold * 0.65);
    return this.normalize(trimmed);
  },

  trimSilence(audio, threshold) {
    const padding = Math.floor(this.targetSampleRate * 0.18);
    let start = 0;
    let end = audio.length - 1;

    while (start < audio.length && Math.abs(audio[start]) < threshold) start += 1;
    while (end > start && Math.abs(audio[end]) < threshold) end -= 1;

    start = Math.max(0, start - padding);
    end = Math.min(audio.length - 1, end + padding);
    return audio.slice(start, end + 1);
  },

  normalize(audio) {
    let peak = 0;
    for (let i = 0; i < audio.length; i += 1) {
      peak = Math.max(peak, Math.abs(audio[i]));
    }

    if (peak === 0) return audio;

    const gain = Math.min(4, 0.95 / peak);
    if (gain <= 1.05) return audio;

    const normalized = new Float32Array(audio.length);
    for (let i = 0; i < audio.length; i += 1) {
      normalized[i] = Math.max(-1, Math.min(1, audio[i] * gain));
    }
    return normalized;
  },

  resample(input, inputSampleRate) {
    if (inputSampleRate === this.targetSampleRate) {
      return new Float32Array(input);
    }

    const ratio = inputSampleRate / this.targetSampleRate;
    const outputLength = Math.max(1, Math.round(input.length / ratio));
    const output = new Float32Array(outputLength);

    for (let i = 0; i < outputLength; i += 1) {
      const sourceIndex = i * ratio;
      const leftIndex = Math.floor(sourceIndex);
      const rightIndex = Math.min(leftIndex + 1, input.length - 1);
      const weight = sourceIndex - leftIndex;
      output[i] = input[leftIndex] * (1 - weight) + input[rightIndex] * weight;
    }

    return output;
  },

  mergeChunks(chunks) {
    const totalLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const audio = new Float32Array(totalLength);
    let offset = 0;

    for (const chunk of chunks) {
      audio.set(chunk, offset);
      offset += chunk.length;
    }

    return audio;
  },

  rms(audio) {
    if (!audio.length) return 0;
    let sum = 0;
    for (let i = 0; i < audio.length; i += 1) {
      sum += audio[i] * audio[i];
    }
    return Math.sqrt(sum / audio.length);
  },

  cleanTranscript(text) {
    return (text || '')
      .replace(/\[[^\]]+\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  },

  async stop() {
    if (this.speechStarted) {
      this.finishPhrase();
    }

    this.listening = false;

    if (this.processor) this.processor.disconnect();
    if (this.source) this.source.disconnect();
    if (this.stream) this.stream.getTracks().forEach((track) => track.stop());
    if (this.audioContext && this.audioContext.state !== 'closed') {
      await this.audioContext.close();
    }

    this.audioContext = null;
    this.stream = null;
    this.source = null;
    this.processor = null;
    this.resetCaptureState();
    this.setState('idle');
  },

  resetCaptureState() {
    this.preRollChunks = [];
    this.queue = [];
    this.transcribing = false;
    this.resetPhraseState();
  },

  resetPhraseState() {
    this.speechStarted = false;
    this.phraseChunks = [];
    this.speechMs = 0;
    this.silenceMs = 0;
    this.phraseMs = 0;
  },

  setState(state) {
    if (this.onStateChange) this.onStateChange(state);
  },

  reportError(error) {
    console.error('Voice recognition error:', error);
    if (this.onError) this.onError(error);
  }
};
