const AIService = {
  defaultModel: (window.saraAPI && window.saraAPI.defaultModel) || 'llama3.2:latest',
  messages: [],

  getModel() {
    return SettingsManager.getModel() || this.defaultModel;
  },

  getResponseStyleMessage() {
    const mode = SettingsManager.getResponseMode();

    if (mode === 'long') {
      return {
        role: 'system',
        content: 'Answer in a detailed, helpful way. Include enough context, steps, and examples when useful. Keep the response organized and complete.'
      };
    }

    return {
      role: 'system',
      content: 'Answer briefly and directly. Prefer 1 to 3 short paragraphs or a few concise bullets unless the user explicitly asks for detail.'
    };
  },

  reset() {
    this.messages = [];
  },

  async listModels() {
    return OllamaService.getModels();
  },

  async sendMessage(text, handlers = {}) {
    const prompt = text.trim();
    if (!prompt) return '';

    this.messages.push({ role: 'user', content: prompt });

    let assistantText = '';
    try {
      await OllamaService.streamChat({
        model: this.getModel(),
        messages: [this.getResponseStyleMessage(), ...this.messages],
        onChunk: (chunk) => {
          assistantText += chunk;
          if (handlers.onChunk) handlers.onChunk(chunk, assistantText);
        },
        onComplete: () => {
          this.messages.push({ role: 'assistant', content: assistantText });
          if (handlers.onComplete) handlers.onComplete(assistantText);
        }
      });
      return assistantText;
    } catch (error) {
      this.messages.pop();
      if (handlers.onError) handlers.onError(error);
      throw error;
    }
  }
};
