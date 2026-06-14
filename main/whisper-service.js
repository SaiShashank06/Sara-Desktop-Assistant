const path = require('node:path');
const { loadSaraEnv } = require('./env');

process.env.ORT_LOGGING_LEVEL = process.env.ORT_LOGGING_LEVEL || 'error';
loadSaraEnv();

const { pipeline, env } = require('@xenova/transformers');

const DEFAULT_MODEL = 'Xenova/whisper-base';
const modelName = process.env.SARA_WHISPER_MODEL || DEFAULT_MODEL;
const modelRoot = process.env.SARA_TRANSFORMERS_CACHE || path.join(__dirname, '..', 'models');
const offlineOnly = process.env.SARA_STT_OFFLINE === '1';

// Whisper runs locally. On first use, the free model can be downloaded into
// Sara's local cache; set SARA_STT_OFFLINE=1 to require pre-cached files.
env.allowLocalModels = true;
env.allowRemoteModels = !offlineOnly;
env.localModelPath = modelRoot;
env.cacheDir = modelRoot;

let transcriber = null;

process.on('message', async (msg) => {
  if (msg.type === 'init') {
    try {
      transcriber = await pipeline('automatic-speech-recognition', modelName, {
        cache_dir: modelRoot,
        local_files_only: offlineOnly,
        progress_callback: (progress) => {
          if (progress.status) {
            process.send({
              type: 'init_progress',
              status: progress.status,
              file: progress.file,
              progress: progress.progress
            });
          }
        }
      });
      process.send({ type: 'init_done', model: modelName });
    } catch (e) {
      const hint = offlineOnly
        ? `Offline speech mode is enabled. Pre-cache ${DEFAULT_MODEL} in ${modelRoot} or unset SARA_STT_OFFLINE.`
        : `Sara could not download or load ${DEFAULT_MODEL}. Check internet access for the first run, then restart Sara.`;
      process.send({
        type: 'error',
        error: `${hint} ${e.message || e.toString()}`
      });
    }
  } else if (msg.type === 'transcribe') {
    if (!transcriber) {
      process.send({ type: 'error', error: 'Transcriber not initialized', id: msg.id });
      return;
    }
    try {
      const float32Data = new Float32Array(msg.audio);
      const result = await transcriber(float32Data, {
        language: 'english',
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5
      });
      process.send({ type: 'result', text: result.text.trim(), id: msg.id });
    } catch (e) {
      process.send({ type: 'error', error: e.message || e.toString(), id: msg.id });
    }
  }
});
