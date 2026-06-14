const path = require('node:path');
const { loadSaraEnv } = require('../main/env');

process.env.ORT_LOGGING_LEVEL = process.env.ORT_LOGGING_LEVEL || 'error';
loadSaraEnv();

const { pipeline, env } = require('@xenova/transformers');

const modelName = process.env.SARA_WHISPER_MODEL || 'Xenova/whisper-base';
const modelRoot = process.env.SARA_TRANSFORMERS_CACHE || path.join(__dirname, '..', 'models');
const seenDone = new Set();

env.allowLocalModels = true;
env.allowRemoteModels = true;
env.localModelPath = modelRoot;
env.cacheDir = modelRoot;

async function main() {
  console.log(`Caching ${modelName} in ${modelRoot}`);
  await pipeline('automatic-speech-recognition', modelName, {
    cache_dir: modelRoot,
    progress_callback: (progress) => {
      const file = progress.file || modelName;
      if (progress.status === 'download') {
        console.log(`Downloading ${file}`);
      } else if (progress.status === 'done' && !seenDone.has(file)) {
        seenDone.add(file);
        console.log(`Cached ${file}`);
      }
    }
  });
  console.log(`\nReady: ${modelName}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
