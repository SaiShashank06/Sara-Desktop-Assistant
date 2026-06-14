const ChatManager = {
  input: document.getElementById('chat-input'),
  sendBtn: document.getElementById('send-btn'),
  voiceBtn: document.getElementById('voice-btn'),
  fileUploadBtn: document.getElementById('file-upload-btn'),
  filePanelUploadBtn: document.getElementById('upload-file-panel-btn'),
  container: document.getElementById('messages-container'),

  isRecording: false,
  sending: false,
  wakeState: 'off', // off | waiting | command
  wakeTimeout: null,
  wakeCommandTimeoutMs: 9000,

  init() {
    this.input.addEventListener('input', () => this.autoResizeInput());
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        this.sendMessage();
      }
    });

    this.sendBtn.addEventListener('click', () => this.sendMessage());
    this.voiceBtn.addEventListener('click', () => this.toggleVoice());
    if (this.fileUploadBtn) this.fileUploadBtn.addEventListener('click', () => this.uploadAndAnalyzeFile());
    if (this.filePanelUploadBtn) this.filePanelUploadBtn.addEventListener('click', () => this.uploadAndAnalyzeFile());

    window.addEventListener('error', (event) => {
      this.addMessage(`Unexpected error: ${event.message}`, 'error');
    });
    window.addEventListener('unhandledrejection', (event) => {
      this.addMessage(`Unexpected error: ${event.reason}`, 'error');
    });

    this.input.disabled = false;
    this.input.focus();
    StatusManager.setStatus('idle');
  },

  autoResizeInput() {
    this.input.style.height = 'auto';
    this.input.style.height = `${this.input.scrollHeight}px`;
  },

  async sendMessage() {
    const text = this.input.value.trim();
    this.input.value = '';
    this.autoResizeInput();
    await this.submitText(text);
  },

  async submitText(text) {
    if (!text) return;

    TTSService.stop();

    if (this.sending) {
      this.addMessage('Sara is still answering. Please wait for the current response to finish.', 'error');
      return;
    }

    const automation = await AutomationService.tryHandle(text);
    if (automation.handled) {
      this.addMessage(text, 'user');
      this.addMessage(automation.message, automation.ok ? 'sara' : 'error');
      if (automation.ok) TTSService.speak(automation.message);
      this.finishMessage();
      return;
    }

    if (FileAnalysisService.hasActiveDocument()) {
      await this.askActiveFile(text);
      return;
    }

    this.sending = true;
    this.addMessage(text, 'user');
    this.input.disabled = true;
    StatusManager.setStatus('thinking');

    const saraMsg = this.createEmptyMessage('sara');
    const contentEl = saraMsg.querySelector('.message-content');

    try {
      await AIService.sendMessage(text, {
        onChunk: (_chunk, fullText) => {
          StatusManager.setStatus('speaking');
          contentEl.textContent = fullText;
          this.scrollToBottom();
        },
        onComplete: (assistantText) => {
          TTSService.speak(assistantText);
          this.finishMessage();
        }
      });
    } catch (error) {
      contentEl.textContent = this.formatAIError(error);
      saraMsg.classList.replace('sara-message', 'error-message');
      this.finishMessage();
    } finally {
      this.sending = false;
    }
  },

  async uploadAndAnalyzeFile() {
    TTSService.stop();

    if (this.sending) {
      this.addMessage('Sara is still answering. Please wait before uploading a file.', 'error');
      return;
    }

    this.sending = true;
    this.input.disabled = true;
    StatusManager.setStatus('thinking');

    try {
      const document = await FileAnalysisService.uploadFile();
      if (!document) {
        this.finishMessage();
        return;
      }

      SidebarManager.selectView('chats');
      this.addMessage(`Uploaded ${document.name} (${document.type}, ${document.words} words).`, 'user');
      const saraMsg = this.createEmptyMessage('sara');
      const contentEl = saraMsg.querySelector('.message-content');
      contentEl.textContent = 'Reading file...';

      await FileAnalysisService.summarize({
        onChunk: (_chunk, fullText) => {
          StatusManager.setStatus('speaking');
          contentEl.textContent = fullText;
          this.scrollToBottom();
        },
        onComplete: (assistantText) => {
          TTSService.speak(assistantText);
          this.finishMessage();
        }
      });
    } catch (error) {
      this.addMessage(this.formatFileError(error), 'error');
      this.finishMessage();
    } finally {
      this.sending = false;
    }
  },

  async askActiveFile(question) {
    this.sending = true;
    this.addMessage(question, 'user');
    this.input.disabled = true;
    StatusManager.setStatus('thinking');

    const saraMsg = this.createEmptyMessage('sara');
    const contentEl = saraMsg.querySelector('.message-content');

    try {
      await FileAnalysisService.answerQuestion(question, {
        onChunk: (_chunk, fullText) => {
          StatusManager.setStatus('speaking');
          contentEl.textContent = fullText;
          this.scrollToBottom();
        },
        onComplete: (assistantText) => {
          TTSService.speak(assistantText);
          this.finishMessage();
        }
      });
    } catch (error) {
      contentEl.textContent = this.formatFileError(error);
      saraMsg.classList.replace('sara-message', 'error-message');
      this.finishMessage();
    } finally {
      this.sending = false;
    }
  },

  finishMessage() {
    if (this.isRecording) {
      this.setWakeState('waiting');
    } else {
      this.setWakeState('off');
    }
    this.input.disabled = false;
    this.input.focus();
  },

  createEmptyMessage(sender) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender}-message`;

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = sender === 'user' ? 'U' : sender === 'error' ? '!' : 'S';

    const content = document.createElement('div');
    content.className = 'message-content';

    msgDiv.appendChild(avatar);
    msgDiv.appendChild(content);
    this.container.appendChild(msgDiv);
    this.scrollToBottom();
    return msgDiv;
  },

  addMessage(text, sender) {
    const msgDiv = this.createEmptyMessage(sender);
    msgDiv.querySelector('.message-content').textContent = text;
  },

  scrollToBottom() {
    this.container.scrollTop = this.container.scrollHeight;
  },

  async handleTranscript(transcript) {
    if (!this.isRecording) return;
    if (this.sending) return;

    if (this.wakeState === 'waiting') {
      const wakeResult = this.extractWakeCommand(transcript);
      if (!wakeResult.detected) return;

      TTSService.stop();
      this.setWakeState('command');
      if (wakeResult.command) {
        await this.submitVoiceCommand(wakeResult.command);
      }
      return;
    }

    if (this.wakeState === 'command') {
      await this.submitVoiceCommand(transcript);
    }
  },

  async toggleVoice() {
    if (this.isRecording) {
      this.isRecording = false;
      this.voiceBtn.classList.remove('active-voice');
      await VoiceService.stop();
      this.setWakeState('off');
      return;
    }

    this.isRecording = true;
    this.voiceBtn.classList.add('active-voice');

    try {
      await VoiceService.start({
        onTranscript: (text) => this.handleTranscript(text),
        onError: (error) => this.addMessage(this.formatVoiceError(error), 'error'),
        onStateChange: (state) => {
          if (!this.isRecording) return;
          if (state === 'loading' || state === 'transcribing') StatusManager.setStatus('thinking');
          if (state === 'listening' && !this.sending) this.applyWakeStatus();
        }
      });
      this.setWakeState('waiting');
    } catch (error) {
      this.isRecording = false;
      this.voiceBtn.classList.remove('active-voice');
      this.setWakeState('off');
      this.addMessage(this.formatVoiceError(error), 'error');
    }
  },

  async submitVoiceCommand(command) {
    const text = this.cleanWakeCommand(command);
    if (!text) {
      this.armWakeTimeout();
      return;
    }

    TTSService.stop();
    this.clearWakeTimeout();
    this.input.value = text;
    this.autoResizeInput();
    await this.submitText(text);
    this.input.value = '';
    this.autoResizeInput();
  },

  extractWakeCommand(transcript) {
    const text = (transcript || '').trim();
    const match = text.match(/\b(sara|sarah|sera)\b[\s,;:.-]*/i);
    if (!match) {
      return { detected: false, command: '' };
    }

    return {
      detected: true,
      command: this.cleanWakeCommand(text.slice(match.index + match[0].length))
    };
  },

  cleanWakeCommand(text) {
    return (text || '')
      .replace(/^(please|hey|okay|ok|can you|could you)\b[\s,;:.-]*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  },

  setWakeState(state) {
    this.clearWakeTimeout();
    this.wakeState = state;

    if (state === 'command') {
      this.armWakeTimeout();
    }

    this.applyWakeStatus();
  },

  applyWakeStatus() {
    if (!this.isRecording || this.wakeState === 'off') {
      StatusManager.setStatus('idle');
      return;
    }

    StatusManager.setStatus(this.wakeState === 'command' ? 'listening' : 'sleeping');
  },

  armWakeTimeout() {
    this.clearWakeTimeout();
    this.wakeTimeout = setTimeout(() => {
      if (this.isRecording && this.wakeState === 'command' && !this.sending) {
        this.setWakeState('waiting');
      }
    }, this.wakeCommandTimeoutMs);
  },

  clearWakeTimeout() {
    if (this.wakeTimeout) {
      clearTimeout(this.wakeTimeout);
      this.wakeTimeout = null;
    }
  },

  formatAIError(error) {
    const message = error && error.message ? error.message : String(error);
    if (message.includes('Failed to fetch') || message.includes('127.0.0.1:11434') || message.includes('localhost:11434')) {
      return `I could not reach Ollama at ${OllamaService.baseUrl}. Start Ollama and make sure ${AIService.defaultModel} is installed.`;
    }
    if (message.toLowerCase().includes('model')) {
      return `${message}\n\nTry: ollama pull ${AIService.defaultModel}`;
    }
    return `Ollama error: ${message}`;
  },

  formatFileError(error) {
    const message = error && error.message ? error.message : String(error);
    if (message.includes('Failed to fetch') || message.includes('127.0.0.1:11434') || message.includes('localhost:11434') || message.toLowerCase().includes('ollama')) {
      return this.formatAIError(error);
    }
    return `File analysis error: ${message}`;
  },

  formatVoiceError(error) {
    const message = error && error.message ? error.message : String(error);
    if (message.toLowerCase().includes('permission') || message.toLowerCase().includes('denied')) {
      return 'Microphone permission is required for voice recognition.';
    }
    if (message.includes('Local speech model unavailable')) {
      return message;
    }
    return `Voice recognition error: ${message}`;
  }
};
