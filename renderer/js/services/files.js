const FileAnalysisService = {
  activeDocument: null,
  maxContextChars: 18000,
  elements: {},

  init() {
    this.elements = {
      status: document.getElementById('file-status'),
      activeCard: document.getElementById('active-file-card'),
      activeName: document.getElementById('active-file-name'),
      activeMeta: document.getElementById('active-file-meta'),
      activePreview: document.getElementById('active-file-preview'),
      clearBtn: document.getElementById('clear-file-btn')
    };

    if (this.elements.clearBtn) {
      this.elements.clearBtn.addEventListener('click', () => this.clearActiveDocument());
    }

    this.render();
  },

  hasActiveDocument() {
    return Boolean(this.activeDocument);
  },

  getActiveDocument() {
    return this.activeDocument;
  },

  async uploadFile() {
    if (!window.saraAPI || !window.saraAPI.selectAndExtractFile) {
      throw new Error('File upload is unavailable in this build.');
    }

    this.setStatus('Opening file picker...');
    const document = await window.saraAPI.selectAndExtractFile();
    if (!document) {
      this.setStatus(this.activeDocument ? `Active file: ${this.activeDocument.name}` : 'No file uploaded.');
      return null;
    }

    this.activeDocument = {
      ...document,
      chunks: this.chunkText(document.text)
    };
    this.render();
    this.setStatus(`Ready: ${document.name}`);
    return this.activeDocument;
  },

  clearActiveDocument() {
    this.activeDocument = null;
    this.render();
    this.setStatus('No file uploaded.');
  },

  async summarize(handlers = {}) {
    if (!this.activeDocument) {
      throw new Error('Upload a file before asking for analysis.');
    }

    const doc = this.activeDocument;
    const messages = [
      {
        role: 'system',
        content: [
          'You are Sara, a local file analysis assistant.',
          'Use only the uploaded file content.',
          'Give a clear summary, key points, and useful next questions.',
          'If the file content is incomplete or unclear, say that briefly.'
        ].join(' ')
      },
      {
        role: 'user',
        content: [
          `File name: ${doc.name}`,
          `File type: ${doc.type}`,
          `Extracted words: ${doc.words}`,
          '',
          'Summarize this file:',
          this.getDocumentContext(doc.text)
        ].join('\n')
      }
    ];

    return this.streamFileChat(messages, handlers);
  },

  async answerQuestion(question, handlers = {}) {
    if (!this.activeDocument) {
      throw new Error('Upload a file before asking questions about it.');
    }

    const doc = this.activeDocument;
    const context = this.getRelevantContext(question);
    const messages = [
      {
        role: 'system',
        content: [
          'You are Sara, answering questions about a user-uploaded file.',
          'Use only the provided file excerpts.',
          'If the answer is not present in the file, say you cannot find it in the uploaded document.',
          'Keep the answer grounded and cite short section labels like "Excerpt 2" when useful.'
        ].join(' ')
      },
      {
        role: 'user',
        content: [
          `File name: ${doc.name}`,
          `Question: ${question}`,
          '',
          'Relevant file excerpts:',
          context
        ].join('\n')
      }
    ];

    return this.streamFileChat(messages, handlers);
  },

  async streamFileChat(messages, handlers = {}) {
    let assistantText = '';

    await OllamaService.streamChat({
      model: SettingsManager.getModel() || AIService.defaultModel,
      messages,
      onChunk: (chunk) => {
        assistantText += chunk;
        if (handlers.onChunk) handlers.onChunk(chunk, assistantText);
      },
      onComplete: () => {
        if (handlers.onComplete) handlers.onComplete(assistantText);
      }
    });

    return assistantText;
  },

  getDocumentContext(text) {
    const clean = text || '';
    if (clean.length <= this.maxContextChars) return clean;

    const headLength = Math.floor(this.maxContextChars * 0.7);
    const tailLength = this.maxContextChars - headLength;
    return [
      clean.slice(0, headLength),
      '\n\n[Middle content omitted to fit local model context]\n\n',
      clean.slice(-tailLength)
    ].join('');
  },

  getRelevantContext(question) {
    const doc = this.activeDocument;
    if (!doc) return '';

    const chunks = doc.chunks.length ? doc.chunks : this.chunkText(doc.text);
    const keywords = this.getKeywords(question);
    const scored = chunks.map((chunk, index) => ({
      index,
      text: chunk,
      score: this.scoreChunk(chunk, keywords)
    }));

    const selected = scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .sort((a, b) => a.index - b.index);

    const best = selected.some((item) => item.score > 0) ? selected : scored.slice(0, 4);
    let context = '';

    for (const item of best) {
      const next = `Excerpt ${item.index + 1}:\n${item.text}\n\n`;
      if (context.length + next.length > this.maxContextChars) break;
      context += next;
    }

    return context.trim() || this.getDocumentContext(doc.text);
  },

  chunkText(text) {
    const clean = normalizeWhitespace(text || '');
    const size = 3500;
    const overlap = 350;
    const chunks = [];

    for (let start = 0; start < clean.length; start += size - overlap) {
      const chunk = clean.slice(start, start + size).trim();
      if (chunk) chunks.push(chunk);
      if (start + size >= clean.length) break;
    }

    return chunks;
  },

  getKeywords(question) {
    const stopwords = new Set(['about', 'after', 'again', 'also', 'and', 'are', 'ask', 'can', 'could', 'does', 'file', 'for', 'from', 'have', 'how', 'into', 'please', 'that', 'the', 'this', 'what', 'when', 'where', 'which', 'with', 'would', 'your']);
    return normalizeWhitespace(question || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2 && !stopwords.has(word));
  },

  scoreChunk(chunk, keywords) {
    if (!keywords.length) return 0;
    const lower = chunk.toLowerCase();
    return keywords.reduce((score, keyword) => {
      const matches = lower.match(new RegExp(`\\b${this.escapeRegExp(keyword)}\\b`, 'g'));
      return score + (matches ? matches.length : 0);
    }, 0);
  },

  escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  },

  render() {
    const doc = this.activeDocument;
    if (!this.elements.activeCard) return;

    this.elements.activeCard.hidden = !doc;
    if (!doc) {
      if (this.elements.status) this.elements.status.textContent = 'Upload a PDF, TXT, or DOCX to summarize it and ask questions in chat.';
      return;
    }

    this.elements.activeName.textContent = doc.name;
    this.elements.activeMeta.textContent = `${doc.type} - ${doc.words} words - ${this.formatBytes(doc.size)}`;
    this.elements.activePreview.textContent = doc.text.slice(0, 700);
  },

  setStatus(message) {
    if (this.elements.status) this.elements.status.textContent = message;
  },

  formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
};

function normalizeWhitespace(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}
