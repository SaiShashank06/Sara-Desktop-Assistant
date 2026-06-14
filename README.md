# Sara - Local AI Desktop Assistant

Sara is a local-first Electron desktop assistant built for Windows. It combines local AI chat, Ollama model switching, voice input, wake-word activation, text-to-speech, desktop automation, file analysis, and real-time system monitoring in one desktop application.

Sara is designed to run locally on your machine. It connects to Ollama at `127.0.0.1:11434` and uses local models such as `llama3.2:latest`.

## Features

### Local AI Chat

Sara connects to a local Ollama server and streams AI responses directly into the chat interface.

Features include:

- Local Ollama integration
- Default support for `llama3.2:latest`
- Model switching from Settings
- Streaming chat responses
- Short/long response mode toggle
- Graceful error handling when Ollama is unavailable

### Voice Recognition

Sara includes local voice recognition support using Whisper through Transformers.

Features include:

- Microphone input
- Continuous listening mode
- Local speech-to-text processing
- Recognized speech displayed in chat
- Speech automatically sent to the AI service
- Visual microphone animation while listening
- No paid cloud speech API required

### Wake Word Detection

Sara stays idle until the wake word is detected.

Wake word:

```text
Sara
Flow:
Sara listens locally.
When the wake word is detected, Sara accepts the next command.
The command is processed.
Sara returns to idle/listening mode.
Text-to-Speech
Sara can read AI responses aloud using the local system speech engine.
Features include:
Read AI responses aloud
Voice on/off toggle
Female voice preference
Stop speaking when interrupted
Safe response queue handling
Free local solution using browser/system speech synthesis
Desktop Automation
Sara can open local applications and websites from natural language commands.
Examples:
Sara open Brave
Sara open VS Code
Sara open Downloads
Sara open This PC
Sara open YouTube
Sara open github.com
Supported actions include:
Open Brave browser
Open VS Code
Open File Explorer
Open Downloads folder
Open This PC
Open websites
Open custom applications configured in Settings
File Analysis Engine
Sara can analyze local documents.
Supported formats:
PDF
TXT
DOCX
Features:
Upload documents
Extract readable text locally
Summarize uploaded files using local AI
Ask questions about uploaded files
Display analysis in chat
Keep uploaded file context active for follow-up questions
Note: Image-only/scanned PDFs require OCR and may not extract text correctly.
System Monitoring Dashboard
Sara includes a real-time system monitor.
Metrics include:
CPU usage
GPU usage
GPU temperature where available
RAM usage
Battery percentage
Real-time updates
GPU temperature support depends on the system and drivers. NVIDIA GPUs can use nvidia-smi; other GPUs may need local hardware sensor support.
Tech Stack
Electron
JavaScript
HTML/CSS
Ollama
Local Whisper/Transformers speech-to-text
Local system text-to-speech
Node.js IPC services
Requirements
Before running Sara, install:
Node.js
npm
Ollama
Git
Install Ollama from:
https://ollama.com
Then install the default model:
ollama pull llama3.2
You can also install other Ollama models:
ollama pull mistral
ollama pull phi3
ollama pull gemma
Any installed Ollama model should appear in Sara's Settings model dropdown.
Project Setup
Clone the repository:
git clone https://github.com/YOUR_USERNAME/sara.git
cd sara
Install dependencies:
npm install
Create your local environment file:
cp .env.example .env
On Windows PowerShell, use:
Copy-Item .env.example .env
Default .env values:
OLLAMA_BASE_URL=http://127.0.0.1:11434
SARA_DEFAULT_MODEL=llama3.2:latest
SARA_WHISPER_MODEL=Xenova/whisper-base
SARA_TRANSFORMERS_CACHE=./models
SARA_STT_OFFLINE=1
Environment Variables
OLLAMA_BASE_URL
The local Ollama API URL.
Default:
OLLAMA_BASE_URL=http://127.0.0.1:11434
SARA_DEFAULT_MODEL
The default Ollama model used by Sara.
Default:
SARA_DEFAULT_MODEL=llama3.2:latest
SARA_WHISPER_MODEL
The local speech-to-text model.
Default:
SARA_WHISPER_MODEL=Xenova/whisper-base
SARA_TRANSFORMERS_CACHE
The local folder where speech models are cached.
Default:
SARA_TRANSFORMERS_CACHE=./models
SARA_STT_OFFLINE
Forces speech-to-text to use local cached model files only.
Default:
SARA_STT_OFFLINE=1
Running the App
Start Ollama first:
ollama serve
In another terminal, start Sara:
npm start
If Ollama is already running in the background, you can simply run:
npm start
Preparing Local Speech Recognition
Sara uses a local Whisper model for speech-to-text.
To cache the speech model locally:
npm run cache-stt
If the model is not cached and offline mode is enabled, Sara may show an error like:
Local speech model unavailable
To fix it:
Run:
npm run cache-stt
Restart Sara.
How to Use Sara
Chat
Type a message in the chat input and press Enter.
Switch AI Model
Open Settings.
Select an installed Ollama model.
Continue chatting.
Short or Long Responses
Use the Short/Long button near the chat input.
Short: concise answers
Long: detailed answers
Voice Input
Click the microphone button.
Sara will begin listening locally.
Say:
Sara
Then speak your command.
Example:
Sara summarize this file
Sara open Brave
Sara what is the CPU usage
Text-to-Speech
Open Settings and enable voice output.
Sara will read AI responses aloud using the local system voice.
File Analysis
Open the Files tab or click the upload button in chat.
Select a PDF, TXT, or DOCX file.
Sara extracts the text locally.
Sara summarizes the file in chat.
Ask follow-up questions.
Example questions:
What is this document about?
List the key points.
Summarize chapter 2.
What action items are mentioned?
Desktop Automation
Examples:
Sara open Brave
Sara open VS Code
Sara open Downloads
Sara open This PC
Sara open YouTube
Sara open google.com
Custom apps can be added from Settings.
System Monitor
Open the System Monitor tab to view:
CPU usage
GPU usage
GPU temperature
RAM usage
Battery percentage
The dashboard updates automatically.
GitHub Safety Notes
Do not commit your real .env file.
This project includes:
.env.example
for safe public configuration.
The real .env file is ignored by Git:
.env
node_modules
Recommended Git Commands
Check status:
git status
Add safe files:
git add .
Make sure .env is not staged:
git status
Commit:
git commit -m "Initial Sara desktop assistant implementation"
Add your GitHub remote:
git remote add origin https://github.com/YOUR_USERNAME/sara.git
Push:
git push -u origin main
Troubleshooting
Ollama Connection Error
If Sara says it cannot reach Ollama:
I could not reach Ollama at 127.0.0.1:11434
Start Ollama:
ollama serve
Check installed models:
ollama list
Install the default model:
ollama pull llama3.2
Model Does Not Appear
Restart Sara or reopen Settings.
Also verify:
ollama list
Voice Recognition Error
If Sara says the speech model is unavailable:
npm run cache-stt
Then restart Sara.
GPU Temperature Shows N/A
GPU temperature depends on your GPU driver and available local sensors.
For NVIDIA GPUs, make sure nvidia-smi works:
nvidia-smi
For other GPUs, temperature may not be available.
