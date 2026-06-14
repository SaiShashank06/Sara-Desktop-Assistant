const OllamaService = {
  baseUrl: (window.saraAPI && window.saraAPI.ollamaHost) || 'http://127.0.0.1:11434',
  defaultModel: (window.saraAPI && window.saraAPI.defaultModel) || 'llama3.2:latest',

  async getModels() {
    try {
      if (window.saraAPI && window.saraAPI.listOllamaModels) {
        return await window.saraAPI.listOllamaModels();
      }

      const response = await fetch(`${this.baseUrl}/api/tags`);
      if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
      const data = await response.json();
      return data.models || [];
    } catch (error) {
      console.error("Error fetching models from Ollama:", error);
      throw new Error(`Could not connect to Ollama at ${this.baseUrl}.`);
    }
  },

  async streamChat({ model, messages, onChunk, onComplete }) {
    try {
      if (window.saraAPI && window.saraAPI.streamOllamaChat) {
        await window.saraAPI.streamOllamaChat(
          {
            model: model || this.defaultModel,
            messages
          },
          {
            onChunk,
            onComplete
          }
        );
        return;
      }

      await this.streamChatViaFetch({ model, messages, onChunk, onComplete });
    } catch (error) {
      console.error("Ollama streaming error:", error);
      throw error;
    }
  },

  async streamChatViaFetch({ model, messages, onChunk, onComplete }) {
    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model || this.defaultModel,
        messages,
        stream: true
      })
    });

    if (!response.ok) {
      let details = '';
      try {
        const errorBody = await response.json();
        details = errorBody.error ? ` ${errorBody.error}` : '';
      } catch (_) {
        details = '';
      }
      throw new Error(`Ollama returned ${response.status}.${details}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        if (buffer.trim()) this.parseLine(buffer, onChunk);
        if (onComplete) onComplete();
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        this.parseLine(line, onChunk);
      }
    }
  },

  parseLine(line, onChunk) {
    if (!line.trim()) return;
    const json = JSON.parse(line);
    if (json.error) throw new Error(json.error);
    if (json.message && json.message.content && onChunk) {
      onChunk(json.message.content);
    }
  }
};
