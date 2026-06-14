const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sttAPI', {
  init: async () => {
    return await ipcRenderer.invoke('stt:init');
  },
  transcribe: async (audioDataArray) => {
    return await ipcRenderer.invoke('stt:transcribe', audioDataArray);
  }
});

contextBridge.exposeInMainWorld('saraAPI', {
  ollamaHost: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
  defaultModel: process.env.SARA_DEFAULT_MODEL || 'llama3.2:latest',

  listOllamaModels: async () => {
    return await ipcRenderer.invoke('ollama:list-models');
  },

  streamOllamaChat: async ({ model, messages }, handlers = {}) => {
    const requestId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    const onChunk = (_event, payload) => {
      if (payload.requestId === requestId && handlers.onChunk) {
        handlers.onChunk(payload.content);
      }
    };

    const onComplete = (_event, payload) => {
      if (payload.requestId === requestId && handlers.onComplete) {
        handlers.onComplete();
      }
    };

    ipcRenderer.on('ollama:chat-chunk', onChunk);
    ipcRenderer.on('ollama:chat-complete', onComplete);

    try {
      return await ipcRenderer.invoke('ollama:chat', {
        requestId,
        model,
        messages
      });
    } finally {
      ipcRenderer.removeListener('ollama:chat-chunk', onChunk);
      ipcRenderer.removeListener('ollama:chat-complete', onComplete);
    }
  },

  openDesktopTarget: async (target) => {
    return await ipcRenderer.invoke('automation:open', target);
  },

  selectDesktopApp: async () => {
    return await ipcRenderer.invoke('automation:select-app');
  },

  getSystemMetrics: async () => {
    return await ipcRenderer.invoke('system:get-metrics');
  },

  selectAndExtractFile: async () => {
    return await ipcRenderer.invoke('file:select-and-extract');
  }
});
