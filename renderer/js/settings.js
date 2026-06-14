const SettingsManager = {
  selectedModel: localStorage.getItem('sara_model') || ((window.saraAPI && window.saraAPI.defaultModel) || 'llama3.2:latest'),
  modelSelect: document.getElementById('model-select'),
  statusText: document.getElementById('settings-status'),
  ttsToggle: document.getElementById('tts-toggle'),
  ttsVoiceSelect: document.getElementById('tts-voice-select'),
  ttsStatusText: document.getElementById('tts-status'),
  responseMode: localStorage.getItem('sara_response_mode') || 'short',
  responseModeBtn: document.getElementById('response-mode-btn'),
  customAppNameInput: document.getElementById('custom-app-name'),
  customAppPathInput: document.getElementById('custom-app-path'),
  browseAppBtn: document.getElementById('browse-app-btn'),
  addAppBtn: document.getElementById('add-app-btn'),
  customAppsList: document.getElementById('custom-apps-list'),

  async init() {
    this.modelSelect.addEventListener('change', (e) => {
      this.selectedModel = e.target.value;
      localStorage.setItem('sara_model', this.selectedModel);
    });

    this.initTTSSettings();
    this.initResponseMode();
    this.initAutomationSettings();
    await this.loadModels();
  },

  initAutomationSettings() {
    if (!this.addAppBtn) return;

    this.browseAppBtn.addEventListener('click', async () => {
      const appPath = await window.saraAPI.selectDesktopApp();
      if (appPath) {
        this.customAppPathInput.value = appPath;
      }
    });

    this.addAppBtn.addEventListener('click', () => {
      try {
        AutomationService.addCustomApp(this.customAppNameInput.value, this.customAppPathInput.value);
        this.customAppNameInput.value = '';
        this.customAppPathInput.value = '';
        this.renderCustomApps();
      } catch (error) {
        alert(error.message || error);
      }
    });

    this.renderCustomApps();
  },

  renderCustomApps() {
    if (!this.customAppsList) return;

    const apps = AutomationService.getCustomApps();
    this.customAppsList.innerHTML = '';

    if (apps.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'custom-apps-empty';
      empty.textContent = 'No custom apps added.';
      this.customAppsList.appendChild(empty);
      return;
    }

    apps.forEach((app) => {
      const row = document.createElement('div');
      row.className = 'custom-app-row';

      const info = document.createElement('div');
      info.className = 'custom-app-info';

      const name = document.createElement('strong');
      name.textContent = app.name;

      const appPath = document.createElement('span');
      appPath.textContent = app.path;

      const removeBtn = document.createElement('button');
      removeBtn.className = 'settings-button danger';
      removeBtn.type = 'button';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        AutomationService.removeCustomApp(app.name);
        this.renderCustomApps();
      });

      info.appendChild(name);
      info.appendChild(appPath);
      row.appendChild(info);
      row.appendChild(removeBtn);
      this.customAppsList.appendChild(row);
    });
  },

  initResponseMode() {
    if (!this.responseModeBtn) return;

    this.responseModeBtn.addEventListener('click', () => {
      this.toggleResponseMode();
    });
    this.updateResponseModeButton();
  },

  initTTSSettings() {
    TTSService.init();

    if (!TTSService.isSupported()) {
      this.ttsToggle.disabled = true;
      this.ttsVoiceSelect.disabled = true;
      this.ttsStatusText.textContent = "Local text-to-speech is not available in this runtime.";
      this.ttsStatusText.style.color = "var(--status-listening)";
      return;
    }

    this.ttsToggle.checked = TTSService.enabled;
    this.ttsToggle.addEventListener('change', (event) => {
      TTSService.setEnabled(event.target.checked);
      this.updateTTSStatus();
    });

    this.ttsVoiceSelect.addEventListener('change', (event) => {
      TTSService.setVoice(event.target.value);
      this.updateTTSStatus();
    });
    window.addEventListener('sara:tts-voices-changed', () => this.refreshTTSVoices());

    this.refreshTTSVoices();
    this.updateTTSStatus();
  },

  refreshTTSVoices() {
    if (!this.ttsVoiceSelect || !TTSService.isSupported()) return;

    const voices = TTSService.getVoices();
    const selectedVoice = TTSService.voiceName || '';
    this.ttsVoiceSelect.innerHTML = '';

    const femaleOption = document.createElement('option');
    femaleOption.value = TTSService.autoFemaleVoiceValue;
    femaleOption.textContent = 'Auto female voice (Local)';
    this.ttsVoiceSelect.appendChild(femaleOption);

    if (voices.length === 0) {
      this.ttsVoiceSelect.value = TTSService.autoFemaleVoiceValue;
      return;
    }

    voices.forEach((voice) => {
      const option = document.createElement('option');
      option.value = voice.name;
      const labels = [];
      if (voice.localService === true) labels.push('Local');
      if (TTSService.isFemaleVoice(voice)) labels.push('Female');
      option.textContent = labels.length ? `${voice.name} (${labels.join(', ')})` : voice.name;
      this.ttsVoiceSelect.appendChild(option);
    });

    if (Array.from(this.ttsVoiceSelect.options).some((option) => option.value === selectedVoice)) {
      this.ttsVoiceSelect.value = selectedVoice;
    }
  },

  updateTTSStatus() {
    if (!TTSService.isSupported()) return;

    this.ttsStatusText.textContent = TTSService.enabled
      ? "Local voice output is on."
      : "Local voice output is off.";
    this.ttsStatusText.style.color = TTSService.enabled
      ? "var(--status-speaking)"
      : "var(--text-secondary)";
  },

  async loadModels() {
    try {
      this.statusText.textContent = "Connecting to Ollama...";
      this.statusText.style.color = "var(--text-secondary)";
      
      const models = await AIService.listModels();
      
      this.modelSelect.innerHTML = ''; // Clear loading option
      
      if (models.length === 0) {
        const option = document.createElement('option');
        option.value = AIService.defaultModel;
        option.textContent = AIService.defaultModel;
        this.modelSelect.appendChild(option);
        this.selectedModel = option.value;
        localStorage.setItem('sara_model', this.selectedModel);
        this.statusText.textContent = `Ollama is running, but no models are installed. Run: ollama pull ${AIService.defaultModel}`;
        this.statusText.style.color = "var(--status-thinking)"; // Orange
        return;
      }
      
      models.forEach(model => {
        const option = document.createElement('option');
        option.value = model.name;
        option.textContent = model.name;
        this.modelSelect.appendChild(option);
      });
      
      // Select the saved model, or default to first if not found
      if (Array.from(this.modelSelect.options).some(opt => opt.value === this.selectedModel)) {
        this.modelSelect.value = this.selectedModel;
      } else {
        // Fallback if saved model is missing
        this.selectedModel = Array.from(this.modelSelect.options).some(opt => opt.value === AIService.defaultModel) ? AIService.defaultModel : models[0].name;
        this.modelSelect.value = this.selectedModel;
        localStorage.setItem('sara_model', this.selectedModel);
      }
      
      this.statusText.textContent = `Connected to ${OllamaService.baseUrl}`;
      this.statusText.style.color = "var(--status-speaking)"; // Green
      
    } catch (error) {
      this.modelSelect.innerHTML = '';
      this.statusText.textContent = `Failed to connect to Ollama. Is it running on ${OllamaService.baseUrl}?`;
      this.statusText.style.color = "var(--status-listening)"; // Red
      
      // Add a fallback option
      const option = document.createElement('option');
      option.value = this.selectedModel;
      option.textContent = this.selectedModel + " (Offline)";
      this.modelSelect.appendChild(option);
    }
  },
  
  getModel() {
    return this.selectedModel;
  },

  getResponseMode() {
    return this.responseMode === 'long' ? 'long' : 'short';
  },

  toggleResponseMode() {
    this.responseMode = this.getResponseMode() === 'short' ? 'long' : 'short';
    localStorage.setItem('sara_response_mode', this.responseMode);
    this.updateResponseModeButton();
  },

  updateResponseModeButton() {
    if (!this.responseModeBtn) return;

    const mode = this.getResponseMode();
    this.responseModeBtn.dataset.mode = mode;
    this.responseModeBtn.textContent = mode === 'short' ? 'Short' : 'Long';
    this.responseModeBtn.title = mode === 'short'
      ? 'Responses are concise. Click for long responses.'
      : 'Responses are detailed. Click for short responses.';
  }
};
