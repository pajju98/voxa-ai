# SmartVoice – AI-Powered Voice Assistant Website

SmartVoice is a modern, full-stack, conversational AI voice assistant website inspired by Apple Siri, Google Assistant, and ChatGPT. It enables natural, bidirectional human-computer communication through continuous speech recognition, real-time audio visualization, context-aware AI language modeling, live web search, Wikipedia integration, and browser text-to-speech output.

---

## 🌟 Key Features

### 🎙️ 1. Hybrid Voice Recognition System (Speech-to-Text)
- Real-time voice capture powered by the browser **Web Speech API** (`webkitSpeechRecognition` / `SpeechRecognition`) with automatic seamless fallback to **Web Audio PCM WAV capture + Voice Activity Detection (VAD)** and server-side `/api/transcribe` (`SpeechRecognition`) whenever a browser blocks the Web Speech endpoint (`network` / `service-not-allowed` errors in Edge/Brave/Firefox/WebViews).
- Dynamic visual feedback reflecting assistant states: `IDLE`, `LISTENING`, `PROCESSING`, `SPEAKING`, and `ERROR`.
- Live waveform audio visualization (`WaveformVisualizer`) that animates during speech capture and playback.
- Real-time interim transcript preview and automatic transition to final text.
- Microphone permission error handling with user guidance.
- Voice command interruption (e.g., saying *"Stop speaking"* or *"Be quiet"* immediately silences speech playback).

### 🧠 2. Intelligent AI Engine & Context Memory
- Powered by **Google Gemini (`gemini-3.8-flash`)** via the official `google-genai` Interactions API.
- Seamless intelligent fallback engine combining conversation memory, built-in technical knowledge, and live Wikipedia/news retrieval when cloud API credentials are unavailable or rate-limited.
- Maintains multi-turn conversation memory and context across back-and-forth dialogue.
- Preserves conversation history persistently in **SQLite** with Write-Ahead Logging (WAL) and foreign-key cascades.
- Supports conversation management: create new conversations, rename, browse history, and delete conversations.
- Response regeneration for any previous turn.

### 🔊 3. Text-to-Speech System (Voice Output)
- Natural audio playback powered by the **Browser SpeechSynthesis API**.
- Sentence-boundary chunking to prevent browser speech timeout limits.
- Voice selection dropdown (selects from installed system and browser voices).
- Speech speed adjustments ($0.5\times$ to $2.0\times$).
- Audio controls: Speak response, Pause, Resume, Stop speaking, and Test Voice.
- Configurable **Auto-speak** toggle in Settings.

### ⚡ 4. Command Processing & Action Execution
The assistant automatically detects and executes user intents without needing external LLM roundtrips for system tasks:
- **Time & Date Queries**: *"What time is it?"*, *"What is today's date?"*, *"What day is today?"*.
- **Weather Queries**: *"What's the weather in Bengaluru?"*, *"What is the weather today?"* (live Open-Meteo data).
- **Math Calculations**: *"Calculate 25 * 48"*, *"What is 15% of 200?"*, *"Square root of 144"*.
- **Windows App Launching**: *"Open Calculator"*, *"Open Notepad"*, *"Open File Explorer"*, *"Open VS Code"*, *"Open Edge"*.
- **Web Navigation**: *"Open YouTube"*, *"Open Google"*, *"Open Gmail"*, *"Open Wikipedia"*, *"Open GitHub"*, *"Search Google for Python"*, *"Search YouTube for AI"*.
- **Voice Control**: *"Hey SmartVoice"*, *"Repeat that"*, *"New conversation"*, *"Switch to light mode"*, *"Stop speaking"*.
- **Search Queries**: *"Search for artificial intelligence"*, *"Search for latest technology news"*.

### 🌐 5. Live Web Search, News & Wikipedia Integration
- Real-time news retrieval via **Google News RSS** for current events and headlines with zero API keys required.
- Multi-tier web retrieval via **DuckDuckGo**, **DuckDuckGo Instant Answer JSON API**, and **Wikipedia REST / MediaWiki API** with custom `User-Agent` compliance.
- Transparent attribution: search results and references are displayed as clickable source cards beneath AI responses.
- Explicit "Search" toggle in the input area to force live web retrieval on any query.

### 🎨 6. Premium Futuristic UI/UX
- Default Dark theme styled with rich deep blacks (`#0a0a0f`), purples, and indigo-blue gradients.
- Animated glowing AI Orb (`AssistantOrb`) with custom breathing, spinning, speaking, and pulsing CSS keyframes.
- One-click Light / Dark theme switching.
- Fully responsive sidebar with search filtering, inline renaming, and mobile drawer backdrop.
- Clean typography, markdown rendering (bold, code blocks, bullet points, links), and instant message copy-to-clipboard.

---

## 🛠️ Architecture & Tech Stack

```
Smartvoice_internship/
├── backend/
│   ├── main.py                  # FastAPI application entrypoint & middleware
│   ├── config.py                # Environment configuration & settings
│   ├── requirements.txt         # Pinned Python dependencies
│   ├── .env.example             # Template for environment secrets
│   ├── database/
│   │   ├── connection.py        # SQLAlchemy SQLite engine with WAL pragma
│   │   └── models.py            # Conversation & Message relational models
│   ├── routes/
│   │   ├── chat.py              # POST /api/chat (commands, search, AI, persistence)
│   │   ├── conversations.py     # CRUD /api/conversations + /regenerate
│   │   ├── search.py            # POST /api/search (DuckDuckGo + Wikipedia)
│   │   └── health.py            # GET /api/health
│   ├── services/
│   │   ├── ai_service.py        # Google Gemini integration & prompt builder
│   │   ├── command_service.py   # Voice & intent command pattern parser
│   │   ├── search_service.py    # Multi-engine search provider with fallback
│   │   └── wikipedia_service.py # Wikipedia article & summary resolver
│   ├── schemas/
│   │   └── schemas.py           # Pydantic validation models
│   └── utils/
│       └── helpers.py           # String truncation and text helpers
└── frontend/
    ├── index.html
    ├── vite.config.js           # Vite dev server + /api proxy to port 8000
    ├── package.json
    └── src/
        ├── App.jsx              # Root layout & speech coordinator
        ├── main.jsx             # React DOM root
        ├── index.css            # Tailwind CSS v4 directives
        ├── components/
        │   ├── AssistantOrb.jsx # Animated glowing AI assistant orb
        │   ├── ChatArea.jsx     # Message list, hero screen & suggested questions
        │   ├── InputArea.jsx    # Voice & text input, mic button, speech preview
        │   ├── MessageBubble.jsx# Rendered chat bubble with markdown & sources
        │   ├── Settings.jsx     # Slide-over settings (voices, speed, auto-speak)
        │   ├── Sidebar.jsx      # Conversation history, search & management
        │   ├── ThinkingIndicator.jsx # Bouncing dots loading indicator
        │   └── WaveformVisualizer.jsx# Dynamic audio frequency bars
        ├── context/
        │   └── AppContext.jsx   # Global state management (messages, active conv)
        ├── hooks/
        │   ├── useSpeechRecognition.js # Web Speech API input hook
        │   └── useSpeechSynthesis.js   # Browser text-to-speech hook
        ├── services/
        │   └── api.js           # REST API client
        └── utils/
            └── formatters.js    # Markdown parser, timestamps & text formatters
```

---

## 🚀 Getting Started

### Prerequisites
- **Node.js**: v18.0.0 or higher (v22 tested)
- **Python**: v3.10 or higher (v3.12 tested)
- Modern web browser (Google Chrome, Microsoft Edge, Brave, or Safari) for Web Speech API support.

---

### Step 1: Configure Backend

1. Navigate to the `backend` folder:
   ```bash
   cd backend
   ```

2. Create a Python virtual environment:
   ```bash
   python -m venv venv
   ```

3. Activate the virtual environment:
   - **Windows (PowerShell)**:
     ```powershell
     .\venv\Scripts\Activate.ps1
     ```
   - **Windows (CMD)**:
     ```cmd
     .\venv\Scripts\activate.bat
     ```
   - **Linux / macOS**:
     ```bash
     source venv/bin/activate
     ```

4. Install the backend dependencies:
   ```bash
   pip install -r requirements.txt
   ```

5. Configure your environment variables:
   Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   Open `.env` and insert your **Google Gemini API Key** (obtainable free from [Google AI Studio](https://aistudio.google.com/)):
   ```ini
   GEMINI_API_KEY=your_gemini_api_key_here
   DATABASE_URL=sqlite:///./smartvoice.db
   MAX_CONTEXT_MESSAGES=10
   ```
   *(Note: SmartVoice will still launch and execute commands, date/time, web search, and Wikipedia lookups even if an API key is not yet configured).*

6. Start the FastAPI server:
   ```bash
   uvicorn main:app --reload --port 8000
   ```
   The backend will be running at `http://localhost:8000`. You can test the interactive API docs at `http://localhost:8000/docs`.

---

### Step 2: Configure & Start Frontend

1. In a new terminal window, navigate to the `frontend` folder:
   ```bash
   cd frontend
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the Vite development server:
   ```bash
   npm run dev
   ```

4. Open your browser and navigate to:
   ```
   http://localhost:5173
   ```

---

## 📡 REST API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Service health status and AI configuration check |
| `POST` | `/api/chat` | Main conversational endpoint (handles commands, search, AI & memory) |
| `GET` | `/api/conversations` | Retrieve all past conversations with message counts |
| `GET` | `/api/conversations/{id}` | Retrieve full message thread for a conversation |
| `PATCH` | `/api/conversations/{id}` | Rename conversation title |
| `DELETE` | `/api/conversations/{id}` | Delete a conversation and its messages |
| `POST` | `/api/conversations/{id}/regenerate` | Re-run AI generation for the last user query |
| `POST` | `/api/search` | Standalone multi-engine web search query |

---

## 🧪 Testing Verification Report

The system has undergone comprehensive end-to-end automated testing:

1. **API Endpoint Verification**:
   - `GET /api/health` passed (HTTP 200).
   - Time command (*"what is the current time?"*) answered accurately (HTTP 200).
   - Date command (*"what is today's date?"*) answered accurately (HTTP 200).
   - Navigation command (*"open youtube"*) returned action payload `{"type": "open_url", "url": "https://www.youtube.com"}` (HTTP 200).
   - Missing-key graceful fallback verified without crashes (HTTP 200).
   - Full conversation CRUD lifecycle (Create, List, Read, Rename, Regenerate, Delete) verified with database cascade integrity.
2. **Search & Fallback Engine**:
   - Multi-tier search tested: DuckDuckGo with automatic graceful fallback to Wikipedia API with `SmartVoiceBot/1.0` user-agent header.
   - Tested successfully with knowledge extraction for queries like *"Python programming language"* and *"Artificial intelligence"*.
3. **Frontend Compilation**:
   - Vite + React + Tailwind CSS v4 compiled with zero errors or warnings (`dist/` built in 2.51s).
4. **Voice Interruption & Audio Guard**:
   - Audio feedback loops prevented by stopping speech synthesis prior to activating voice recognition.
   - Speech transcript phrase matching (*"stop speaking"*, *"be quiet"*) halts speech playback immediately.

---

## 🔒 Security & Privacy
- **API Keys**: All credentials reside strictly in the backend `.env` file and are never sent to or bundled in client code.
- **URL Sanitization**: Web navigation actions are restricted to verified domain mappings and HTTPS protocols.
- **SQL Injection Prevention**: All database queries are executed via SQLAlchemy ORM parameterized statements.
- **CORS Protection**: Restricted to local frontend origins (`localhost:5173`, `localhost:3000`).

---

## 💡 Usage Examples

- **Voice Query**: Click the microphone icon, say: *"Explain artificial intelligence in three sentences."*
- **Follow-up Context**: Say or type: *"Can you give me a real-world example of that?"* (The assistant retains context from the previous turn).
- **Current Information**: Click the "Search" pill or ask: *"What are the latest developments in quantum computing?"*
- **Action**: Say: *"Open YouTube"* (SmartVoice confirms and opens YouTube in a new tab).
- **Time/Date**: Say: *"What time is it right now?"* or *"What is today's date?"*
- **Stop Speech**: Say *"Stop speaking"* or click the red "Stop Speaking" button in the header.
