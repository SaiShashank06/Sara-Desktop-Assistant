const TTSService = {
  enabled: localStorage.getItem('sara_tts_enabled') === 'true',
  autoFemaleVoiceValue: '__auto_female__',
  voiceName: localStorage.getItem('sara_tts_female_upgrade') === 'true'
    ? (localStorage.getItem('sara_tts_voice') || '__auto_female__')
    : '__auto_female__',
  queue: [],
  speaking: false,
  currentUtterance: null,
  cancelToken: 0,
  voices: [],
  femaleVoicePatterns: [
    'zira',
    'jenny',
    'aria',
    'sonia',
    'hazel',
    'susan',
    'heera',
    'ravi female',
    'natasha',
    'samantha',
    'victoria',
    'karen',
    'moira',
    'tessa',
    'fiona',
    'serena',
    'female',
    'woman'
  ],

  init() {
    if (!this.isSupported()) return;

    if (localStorage.getItem('sara_tts_female_upgrade') !== 'true') {
      localStorage.setItem('sara_tts_voice', this.autoFemaleVoiceValue);
      localStorage.setItem('sara_tts_female_upgrade', 'true');
    }

    this.loadVoices();
    window.speechSynthesis.onvoiceschanged = () => this.loadVoices();
  },

  isSupported() {
    return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  },

  loadVoices() {
    if (!this.isSupported()) return [];

    this.voices = window.speechSynthesis.getVoices()
      .filter((voice) => voice.lang && voice.lang.toLowerCase().startsWith('en'))
      .sort((a, b) => {
        const aLocal = a.localService === true ? 0 : 1;
        const bLocal = b.localService === true ? 0 : 1;
        return aLocal - bLocal || a.name.localeCompare(b.name);
      });

    if (!localStorage.getItem('sara_tts_voice')) {
      this.voiceName = this.autoFemaleVoiceValue;
      localStorage.setItem('sara_tts_voice', this.voiceName);
    }

    window.dispatchEvent(new CustomEvent('sara:tts-voices-changed'));

    return this.voices;
  },

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    localStorage.setItem('sara_tts_enabled', String(this.enabled));

    if (!this.enabled) {
      this.stop();
    }
  },

  setVoice(name) {
    this.voiceName = name || '';
    localStorage.setItem('sara_tts_voice', this.voiceName);
  },

  getVoices() {
    return this.voices;
  },

  speak(text) {
    const cleanText = this.cleanText(text);
    if (!this.enabled || !cleanText || !this.isSupported()) return;

    this.queue.push(cleanText);
    this.drainQueue();
  },

  drainQueue() {
    if (this.speaking || this.queue.length === 0 || !this.enabled) return;

    const text = this.queue.shift();
    const utterance = new SpeechSynthesisUtterance(text);
    const token = this.cancelToken;
    const voice = this.resolveVoice();

    if (voice) utterance.voice = voice;
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.volume = 1;

    utterance.onend = () => this.finishUtterance(token);
    utterance.onerror = () => this.finishUtterance(token);

    this.currentUtterance = utterance;
    this.speaking = true;
    window.speechSynthesis.speak(utterance);
  },

  finishUtterance(token) {
    if (token !== this.cancelToken) return;

    this.currentUtterance = null;
    this.speaking = false;
    this.drainQueue();
  },

  stop() {
    this.cancelToken += 1;
    this.queue = [];
    this.currentUtterance = null;
    this.speaking = false;

    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
  },

  resolveVoice() {
    const voices = this.getVoices();
    if (this.voiceName === this.autoFemaleVoiceValue) {
      return this.findFemaleVoice()
        || voices.find((voice) => voice.localService === true)
        || voices[0]
        || null;
    }

    return voices.find((voice) => voice.name === this.voiceName)
      || this.findFemaleVoice()
      || voices[0]
      || null;
  },

  findFemaleVoice() {
    const localFemaleVoice = this.voices.find((voice) => voice.localService === true && this.isFemaleVoice(voice));
    return localFemaleVoice || this.voices.find((voice) => this.isFemaleVoice(voice)) || null;
  },

  isFemaleVoice(voice) {
    const name = `${voice.name || ''} ${voice.voiceURI || ''}`.toLowerCase();
    return this.femaleVoicePatterns.some((pattern) => name.includes(pattern));
  },

  cleanText(text) {
    return (text || '')
      .replace(/```[\s\S]*?```/g, 'code block omitted')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[#*_>~|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
};
