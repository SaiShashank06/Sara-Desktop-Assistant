const { app, BrowserWindow, ipcMain, session, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const zlib = require('node:zlib');
const { execFile, spawn } = require('node:child_process');
const AdmZip = require('adm-zip');
const { loadSaraEnv } = require('./env');

loadSaraEnv();

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
let previousCpuSnapshot = readCpuSnapshot();

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#0d0d0d', // Match dark theme background
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    // Modern frameless window look
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0d0d0d',
      symbolColor: '#ffffff'
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') {
      return callback(true); // Allow microphone access
    }
    callback(false);
  });

  // Handle Whisper AI using a pure Node.js child process to completely bypass Electron's native threading deadlocks
  const { fork } = require('child_process');
  
  let whisperService = null;
  let whisperReady = false;
  let whisperStarting = null;
  let pendingTranscriptions = new Map();
  let msgId = 0;
  
  ipcMain.handle('stt:init', async () => {
    if (whisperReady) return true;
    if (whisperStarting) return whisperStarting;
    
    whisperStarting = new Promise((resolve, reject) => {
      whisperService = fork(path.join(__dirname, 'whisper-service.js'));
      
      whisperService.on('message', (msg) => {
        if (msg.type === 'init_done') {
          whisperReady = true;
          whisperStarting = null;
          resolve(true);
        } else if (msg.type === 'result') {
          const p = pendingTranscriptions.get(msg.id);
          if (p) {
            p.resolve(msg.text);
            pendingTranscriptions.delete(msg.id);
          }
        } else if (msg.type === 'error') {
          if (msg.id) {
            const p = pendingTranscriptions.get(msg.id);
            if (p) {
              p.reject(new Error(msg.error));
              pendingTranscriptions.delete(msg.id);
            }
          } else {
            whisperStarting = null;
            reject(new Error(msg.error));
          }
        }
      });
      
      whisperService.on('error', (err) => {
         console.error("Whisper Child Process Error:", err);
      });
      
      whisperService.on('exit', (code) => {
         console.error("Whisper Child Process Exited with code:", code);
         whisperReady = false;
         whisperStarting = null;
         for (const [, pending] of pendingTranscriptions) {
           pending.reject(new Error('Speech recognition service stopped unexpectedly.'));
         }
         pendingTranscriptions.clear();
      });
      
      whisperService.send({ type: 'init' });
    });

    return whisperStarting;
  });

  ipcMain.handle('stt:transcribe', async (event, audioDataArray) => {
    if (!whisperReady) throw new Error("Whisper not initialized");
    
    return new Promise((resolve, reject) => {
      const id = ++msgId;
      pendingTranscriptions.set(id, { resolve, reject });
      whisperService.send({ type: 'transcribe', audio: audioDataArray, id });
    });
  });

  ipcMain.handle('ollama:list-models', async () => {
    const response = await fetch(`${OLLAMA_BASE_URL}/api/tags`);
    if (!response.ok) {
      throw new Error(`Ollama returned ${response.status} while loading models.`);
    }

    const data = await response.json();
    return data.models || [];
  });

  ipcMain.handle('ollama:chat', async (event, { requestId, model, messages }) => {
    const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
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
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        sendOllamaChunk(event.sender, requestId, line);
      }
    }

    if (buffer.trim()) {
      sendOllamaChunk(event.sender, requestId, buffer);
    }

    event.sender.send('ollama:chat-complete', { requestId });
    return true;
  });

  ipcMain.handle('automation:open', async (_event, target) => {
    return openDesktopTarget(target);
  });

  ipcMain.handle('automation:select-app', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choose application',
      properties: ['openFile'],
      filters: [
        { name: 'Applications', extensions: ['exe', 'bat', 'cmd', 'lnk'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0];
  });

  ipcMain.handle('file:select-and-extract', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choose document',
      properties: ['openFile'],
      filters: [
        { name: 'Documents', extensions: ['pdf', 'txt', 'docx'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'Text', extensions: ['txt'] },
        { name: 'Word Document', extensions: ['docx'] }
      ]
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return extractDocument(result.filePaths[0]);
  });

  ipcMain.handle('system:get-metrics', async () => {
    return getSystemMetrics();
  });

  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

function sendOllamaChunk(sender, requestId, line) {
  if (!line.trim()) return;

  const json = JSON.parse(line);
  if (json.error) {
    throw new Error(json.error);
  }

  if (json.message && json.message.content) {
    sender.send('ollama:chat-chunk', {
      requestId,
      content: json.message.content
    });
  }
}

function openDesktopTarget(target) {
  if (!target || typeof target !== 'object') {
    throw new Error('No desktop target was provided.');
  }

  const type = target.type;

  if (type === 'brave') {
    return launchFirstAvailable([
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      'brave.exe',
      'brave'
    ], 'Brave');
  }

  if (type === 'vscode') {
    return launchFirstAvailable([
      path.join(process.env.LOCALAPPDATA || '', 'Programs\\Microsoft VS Code\\Code.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft VS Code\\Code.exe'),
      'Code.exe',
      'code'
    ], 'VS Code');
  }

  if (type === 'explorer') {
    return launchProcess('explorer.exe', [], 'File Explorer');
  }

  if (type === 'thispc') {
    return launchProcess('explorer.exe', ['shell:MyComputerFolder'], 'This PC');
  }

  if (type === 'website') {
    const websiteUrl = normalizeWebsiteUrl(target.url);
    return launchFirstAvailable([
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      'brave.exe',
      'brave'
    ], target.label || websiteUrl, [websiteUrl]);
  }

  if (type === 'downloads') {
    return launchProcess('explorer.exe', [path.join(os.homedir(), 'Downloads')], 'Downloads');
  }

  if (type === 'custom') {
    return launchCustomTarget(target.path, target.name || 'custom application');
  }

  throw new Error(`Unknown desktop target: ${type}`);
}

function launchCustomTarget(targetPath, label) {
  if (!targetPath || typeof targetPath !== 'string') {
    throw new Error(`No path configured for ${label}.`);
  }

  const resolvedPath = path.resolve(targetPath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`${label} was not found at ${resolvedPath}.`);
  }

  const stats = fs.statSync(resolvedPath);
  if (stats.isDirectory()) {
    return launchProcess('explorer.exe', [resolvedPath], label);
  }

  return launchProcess(resolvedPath, [], label);
}

function normalizeWebsiteUrl(value) {
  if (!value || typeof value !== 'string') {
    throw new Error('No website URL was provided.');
  }

  const parsed = new URL(value);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https websites can be opened.');
  }

  return parsed.toString();
}

function launchFirstAvailable(candidates, label, args = []) {
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && !fs.existsSync(candidate)) {
      continue;
    }

    try {
      return launchProcess(candidate, args, label);
    } catch (_) {
      continue;
    }
  }

  throw new Error(`Could not open ${label}. Install it or add it as a custom app in Settings.`);
}

function launchProcess(command, args, label) {
  const extension = path.extname(command).toLowerCase();
  const useShell = !path.isAbsolute(command) || extension === '.lnk' || extension === '.bat' || extension === '.cmd';
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    shell: useShell,
    windowsHide: false
  });

  child.on('error', (error) => {
    console.error(`Failed to open ${label}:`, error);
  });
  child.unref();

  return {
    ok: true,
    label
  };
}

async function getSystemMetrics() {
  const [cpu, gpu, battery] = await Promise.all([
    getCpuUsage(),
    getGpuMetrics(),
    getBatteryPercentage()
  ]);
  const ram = getRamUsage();

  return {
    timestamp: Date.now(),
    cpu,
    gpu,
    ram,
    battery
  };
}

function getCpuUsage() {
  return new Promise((resolve) => {
    const current = readCpuSnapshot();
    const previous = previousCpuSnapshot;
    previousCpuSnapshot = current;

    const idleDelta = current.idle - previous.idle;
    const totalDelta = current.total - previous.total;
    const usage = totalDelta > 0 ? 100 - (idleDelta / totalDelta) * 100 : 0;

    resolve({
      usage: clampPercent(usage),
      cores: os.cpus().length,
      model: os.cpus()[0] ? os.cpus()[0].model : 'CPU'
    });
  });
}

function readCpuSnapshot() {
  return os.cpus().reduce((snapshot, cpu) => {
    const total = Object.values(cpu.times).reduce((sum, value) => sum + value, 0);
    snapshot.idle += cpu.times.idle;
    snapshot.total += total;
    return snapshot;
  }, { idle: 0, total: 0 });
}

function getRamUsage() {
  const total = os.totalmem();
  const free = os.freemem();
  const used = total - free;

  return {
    usage: clampPercent((used / total) * 100),
    used,
    total,
    free
  };
}

async function getBatteryPercentage() {
  if (process.platform !== 'win32') {
    return { percent: null, charging: null, available: false };
  }

  try {
    const output = await execPowerShell([
      'Get-CimInstance Win32_Battery',
      'Select-Object -First 1 EstimatedChargeRemaining, BatteryStatus',
      'ConvertTo-Json -Compress'
    ].join(' | '));

    if (!output.trim()) {
      return { percent: null, charging: null, available: false };
    }

    const battery = JSON.parse(output);
    const status = Number(battery.BatteryStatus);

    return {
      percent: Number.isFinite(Number(battery.EstimatedChargeRemaining))
        ? clampPercent(Number(battery.EstimatedChargeRemaining))
        : null,
      charging: status === 2 || status === 6 || status === 7 || status === 8 || status === 9,
      available: true
    };
  } catch (_) {
    return { percent: null, charging: null, available: false };
  }
}

async function getGpuMetrics() {
  const [nvidia, hardwareMonitor, windowsUsage] = await Promise.all([
    getNvidiaGpuMetrics(),
    getHardwareMonitorGpuMetrics(),
    getWindowsGpuUsage()
  ]);

  return {
    usage: nvidia.usage ?? hardwareMonitor.usage ?? windowsUsage.usage,
    temperature: nvidia.temperature ?? hardwareMonitor.temperature,
    name: nvidia.name || hardwareMonitor.name || windowsUsage.name || 'GPU',
    available: nvidia.usage !== null || hardwareMonitor.usage !== null || windowsUsage.usage !== null || nvidia.temperature !== null || hardwareMonitor.temperature !== null
  };
}

async function getNvidiaGpuMetrics() {
  try {
    const output = await execCommand('nvidia-smi', [
      '--query-gpu=name,utilization.gpu,temperature.gpu',
      '--format=csv,noheader,nounits'
    ], 2500);

    const line = output.split(/\r?\n/).find(Boolean);
    if (!line) throw new Error('No NVIDIA GPU data');

    const [name, usage, temperature] = line.split(',').map((part) => part.trim());
    return {
      name,
      usage: Number.isFinite(Number(usage)) ? clampPercent(Number(usage)) : null,
      temperature: Number.isFinite(Number(temperature)) ? Number(temperature) : null
    };
  } catch (_) {
    return { name: null, usage: null, temperature: null };
  }
}

async function getWindowsGpuUsage() {
  if (process.platform !== 'win32') return { name: null, usage: null };

  try {
    const output = await execPowerShell([
      '$samples = (Get-Counter "\\GPU Engine(*)\\Utilization Percentage" -ErrorAction Stop).CounterSamples',
      '$usage = ($samples | Where-Object { $_.InstanceName -match "engtype_3d|engtype_compute|engtype_video" } | Measure-Object CookedValue -Sum).Sum',
      '$gpu = Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name',
      '[pscustomobject]@{ Name = $gpu; Usage = [math]::Min(100, [math]::Round($usage, 1)) } | ConvertTo-Json -Compress'
    ].join('; '));

    const data = JSON.parse(output);
    return {
      name: data.Name || null,
      usage: Number.isFinite(Number(data.Usage)) ? clampPercent(Number(data.Usage)) : null
    };
  } catch (_) {
    return { name: null, usage: null };
  }
}

async function getHardwareMonitorGpuMetrics() {
  if (process.platform !== 'win32') return { name: null, usage: null, temperature: null };

  try {
    const output = await execPowerShell([
      '$namespaces = @("root\\LibreHardwareMonitor", "root\\OpenHardwareMonitor")',
      '$result = $null',
      'foreach ($ns in $namespaces) {',
      '  try {',
      '    $sensors = Get-CimInstance -Namespace $ns -ClassName Sensor -ErrorAction Stop',
      '    $gpuSensors = $sensors | Where-Object { $_.Identifier -match "/gpu" -or $_.Name -match "gpu" }',
      '    $temp = $gpuSensors | Where-Object { $_.SensorType -eq "Temperature" } | Sort-Object Name | Select-Object -First 1',
      '    $load = $gpuSensors | Where-Object { $_.SensorType -eq "Load" -and $_.Name -match "core|gpu|3d" } | Sort-Object Name | Select-Object -First 1',
      '    if ($temp -or $load) {',
      '      $result = [pscustomobject]@{ Name = "GPU"; Usage = $load.Value; Temperature = $temp.Value }',
      '      break',
      '    }',
      '  } catch {}',
      '}',
      'if ($result) { $result | ConvertTo-Json -Compress }'
    ].join('; '));

    if (!output.trim()) {
      return { name: null, usage: null, temperature: null };
    }

    const data = JSON.parse(output);
    const usage = Number(data.Usage);
    const temperature = Number(data.Temperature);
    return {
      name: data.Name || null,
      usage: Number.isFinite(usage) ? clampPercent(usage) : null,
      temperature: Number.isFinite(temperature) && temperature > 0 ? temperature : null
    };
  } catch (_) {
    return { name: null, usage: null, temperature: null };
  }
}

function execPowerShell(command) {
  return execCommand('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    command
  ], 4000);
}

function execCommand(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, {
      timeout: timeoutMs,
      windowsHide: true
    }, (error, stdout) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(stdout || '');
    });

    child.on('error', reject);
  });
}

function clampPercent(value) {
  if (!Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

async function extractDocument(filePath) {
  const stats = await fs.promises.stat(filePath);
  const maxBytes = 50 * 1024 * 1024;
  if (stats.size > maxBytes) {
    throw new Error('File is too large. Please choose a PDF, TXT, or DOCX under 50 MB.');
  }

  const ext = path.extname(filePath).toLowerCase();
  let text = '';

  if (ext === '.txt') {
    text = await extractTxt(filePath);
  } else if (ext === '.docx') {
    text = await extractDocx(filePath);
  } else if (ext === '.pdf') {
    text = await extractPdf(filePath);
  } else {
    throw new Error('Unsupported file type. Please upload PDF, TXT, or DOCX.');
  }

  text = normalizeDocumentText(text);
  if (!text) {
    throw new Error('I could not extract readable text from this file.');
  }

  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name: path.basename(filePath),
    path: filePath,
    type: ext.slice(1).toUpperCase(),
    size: stats.size,
    characters: text.length,
    words: countWords(text),
    text
  };
}

async function extractTxt(filePath) {
  const buffer = await fs.promises.readFile(filePath);
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.slice(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return swapUtf16Be(buffer.slice(2)).toString('utf16le');
  }
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

async function extractDocx(filePath) {
  const zip = new AdmZip(filePath);
  const parts = [
    'word/document.xml',
    ...zip.getEntries()
      .map((entry) => entry.entryName)
      .filter((name) => /^word\/(header|footer|footnotes|endnotes)\d*\.xml$/i.test(name))
  ];

  return parts
    .map((name) => {
      const entry = zip.getEntry(name);
      return entry ? extractWordXml(entry.getData().toString('utf8')) : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

async function extractPdf(filePath) {
  const buffer = await fs.promises.readFile(filePath);
  const source = buffer.toString('latin1');
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n?([\s\S]*?)\r?\n?endstream/g;
  const chunks = [];
  let match;

  while ((match = streamRegex.exec(source)) !== null) {
    const dictionary = match[1];
    let stream = Buffer.from(match[2], 'latin1');

    if (/\/FlateDecode\b/.test(dictionary)) {
      try {
        stream = zlib.inflateSync(stream);
      } catch (_) {
        continue;
      }
    }

    const text = extractPdfTextFromStream(stream.toString('latin1'));
    if (text) chunks.push(text);
  }

  if (chunks.length === 0) {
    chunks.push(extractPdfTextFromStream(source));
  }

  return chunks.join('\n');
}

function extractWordXml(xml) {
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractPdfTextFromStream(streamText) {
  const chunks = [];
  const textOperators = /\[((?:.|\r|\n)*?)\]\s*TJ|\((?:\\.|[^\\()])*\)\s*Tj|<([0-9A-Fa-f\s]+)>\s*Tj/g;
  let match;

  while ((match = textOperators.exec(streamText)) !== null) {
    if (match[1]) {
      chunks.push(...extractPdfArrayStrings(match[1]));
    } else if (match[0].startsWith('(')) {
      chunks.push(decodePdfLiteral(match[0].replace(/\)\s*Tj$/, '').slice(1)));
    } else if (match[2]) {
      chunks.push(decodePdfHex(match[2]));
    }
  }

  return chunks.join(' ');
}

function extractPdfArrayStrings(arrayBody) {
  const chunks = [];
  const itemRegex = /\((?:\\.|[^\\()])*\)|<([0-9A-Fa-f\s]+)>|-?\d+(?:\.\d+)?/g;
  let match;

  while ((match = itemRegex.exec(arrayBody)) !== null) {
    const token = match[0];
    if (token.startsWith('(')) {
      chunks.push(decodePdfLiteral(token.slice(1, -1)));
    } else if (token.startsWith('<') && token.endsWith('>')) {
      chunks.push(decodePdfHex(token.slice(1, -1)));
    } else if (Number(token) < -120) {
      chunks.push(' ');
    }
  }

  return chunks;
}

function decodePdfLiteral(value) {
  return value
    .replace(/\\([nrtbf()\\])/g, (_match, char) => {
      const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
      return map[char] || char;
    })
    .replace(/\\([0-7]{1,3})/g, (_match, octal) => String.fromCharCode(parseInt(octal, 8)))
    .replace(/\\\r?\n/g, '');
}

function decodePdfHex(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';

  const padded = clean.length % 2 === 0 ? clean : `${clean}0`;
  const bytes = Buffer.from(padded, 'hex');
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return swapUtf16Be(bytes.slice(2)).toString('utf16le');
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes.slice(2).toString('utf16le');
  }
  return bytes.toString('latin1');
}

function normalizeDocumentText(text) {
  return (text || '')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function countWords(text) {
  const matches = (text || '').match(/\b[\w'-]+\b/g);
  return matches ? matches.length : 0;
}

function swapUtf16Be(buffer) {
  const copy = Buffer.from(buffer);
  for (let i = 0; i + 1 < copy.length; i += 2) {
    const first = copy[i];
    copy[i] = copy[i + 1];
    copy[i + 1] = first;
  }
  return copy;
}
