# Voca

<p align="center">
  <strong>Your voice. Your words. Your device.</strong>
  <br />
  A local-first desktop app for voice dictation, live transcription, and AI-powered notes.
</p>

<p align="center">
  <a href="https://github.com/samShojaiefar/Voca/releases">Download</a>
  ·
  <a href="https://github.com/samShojaiefar/Voca/issues">Report a bug</a>
  ·
  <a href="https://github.com/samShojaiefar/Voca">Source code</a>
</p>

---

## What is Voca?

Voca is a Windows desktop application that turns your voice into text and helps you work with that text afterward.

It combines a global push-to-talk workflow with locally running speech-recognition models. Hold a keyboard shortcut, speak naturally, and Voca transcribes your audio on your computer. The result can be inserted into your active workflow and shown in Voca's compact notch-style interface.

Voca also includes a Note Taker with live transcription and a local language model for cleaning up notes, creating summaries, extracting action items, and asking questions about your notes.

**Local-first by design:** Voca does not require a cloud speech-to-text API or a hosted LLM API for its core transcription and note-assistance workflows. Model files can be downloaded when needed; after the required files are installed, supported features can work offline.

## Features

### Voice dictation

- **Global push-to-talk:** Use a configurable keyboard shortcut to start and stop dictation without switching to the Voca window.
- **Text insertion:** Transcribed speech can be sent to the active application.
- **Compact live interface:** See recording and transcription feedback in Voca's notch-style overlay.
- **Dictation history:** Review recent transcriptions, copy individual entries, or clear the history.
- **Optional Markdown history files:** Save dictations as daily Markdown files in your Documents folder.
- **Language switching:** Configure a primary and secondary dictation language and switch between them with `Ctrl + Shift + L`.

### Speech recognition

Voca uses local speech-recognition engines and model files rather than a cloud transcription API.

- **Whisper:** Multilingual speech recognition powered by [whisper.cpp](https://github.com/ggml-org/whisper.cpp).
- **Persian (Nava):** A separate Persian speech model that can be downloaded on demand.
- **Model selection by language:** Voca selects the appropriate installed model for the active language.
- **Offline transcription:** Once the required model and runtime files are available, speech recognition can run without an internet connection.

The standard Whisper model currently configured by the setup flow is `ggml-base-q5_1.bin`. Persian dictation uses the separate Nava model.

### Note Taker

The built-in Note Taker helps turn recordings and rough text into organized notes.

- **Live meeting transcription:** Record from your microphone and see recognized text added to the note as transcription segments are processed.
- **Manual and automatic language modes:** Work with English, Persian, Arabic, Spanish, French, Italian, and Japanese.
- **Right-to-left support:** Persian and Arabic notes use RTL text direction.
- **Save notes locally:** Create, reopen, and delete saved notes.
- **Clean up text:** Correct recognition noise and improve readability without intentionally changing the note's meaning.
- **Extract action items:** Find explicit tasks in a note and present them as a separate list.
- **Summarize notes:** Create a shorter version of longer notes.
- **Ask questions:** Ask the local model questions about the current note.
- **Copy and export:** Copy note content or export it as a Markdown file.

The Note Taker's AI tools use a local Qwen model served by `llama-server`. The model is downloaded separately from the app installer.

### Personalization and settings

- Configure the dictation shortcut.
- Choose primary and secondary dictation languages.
- Choose between the available Notch and Island interface designs.
- Choose the available Pixel or Serif notch font.
- Control whether dictation history is also written to Markdown files.
- Manage the separately downloaded Persian speech model.

## Screenshots

<!-- Add current screenshots or a demo GIF here. -->

| Dictation | Note Taker | Setup |
| --- | --- | --- |
| <!-- screenshot --> | <!-- screenshot --> | <!-- screenshot --> |

## Download and installation

Voca is currently packaged for Windows.

1. Open the [Releases page](https://github.com/samShojaiefar/Voca/releases).
2. Download the latest Windows installer.
3. Run the installer and open Voca.
4. Follow the first-run setup to grant the required microphone and accessibility/input permissions.
5. Choose your shortcut, language preferences, interface design, and font.
6. Finish setup and start dictating.

### Model downloads

Voca keeps some model files separate from the installer so users do not have to download every model before they know they need it.

| Model | Used for | Download behavior |
| --- | --- | --- |
| Whisper `ggml-base-q5_1.bin` | Standard multilingual dictation | Included in the packaged app resources |
| Nava Persian model | Persian dictation | Downloaded separately when requested; approximately 530 MB |
| Qwen3-0.6B-Q8_0 | Note cleanup, summaries, task extraction, and questions | Downloaded separately from the Note Taker |

The first download of an optional model requires an internet connection. Voca displays download progress and supports cancellation. Downloaded models are stored in the application's user data directory and are kept separately from the installer, so they can remain available after an app update.

Model size, available RAM, CPU performance, and language all affect inference speed and quality.

## Getting started for developers

### Requirements

- Windows 10 or later (Windows is the current packaging target).
- [Git](https://git-scm.com/).
- [Bun](https://bun.sh/).
- A microphone for recording and transcription tests.
- The native runtime binaries and model files required by the features you want to test.

Voca uses native Node/Electron modules and platform-specific binaries. Building and running the desktop app is currently focused on Windows.

### Clone the repository

```bash
git clone https://github.com/samShojaiefar/Voca.git
cd Voca
```

### Install dependencies

```bash
bun install
```

### Run the development app

```bash
bun run dev
```

The development command starts the Next.js development server and launches Electron after the local web server is ready.

### Available scripts

| Command | Description |
| --- | --- |
| `bun run dev` | Start Next.js and Electron for development |
| `bun run next:dev` | Start only the Next.js development server |
| `bun run electron:dev` | Launch Electron after the local server is available |
| `bun run build` | Build the Next.js application |
| `bun run start` | Start the Next.js production server |
| `bun run lint` | Run ESLint |
| `bun run dist` | Build and package the Windows application with Electron Builder |

### Build the Windows installer

```bash
bun run dist
```

Electron Builder writes packaged output to the `dist/` directory.

The build configuration includes the Electron main/preload files, Next.js output, native dependencies, Whisper runtime binaries, and the configured model resources. The Qwen GGUF model is excluded from the packaged resources because it is downloaded separately.

## Architecture

Voca is made of a few cooperating parts:

1. **Next.js renderer** — The setup flow, dictation interface, settings, history, and Note Taker.
2. **Electron main process** — Owns desktop windows, global keyboard input, IPC, local model processes, file access, and system integration.
3. **Electron preload** — Exposes a limited `window.voca` API to the renderer for approved desktop operations.
4. **Audio capture and processing** — Captures microphone audio, prepares audio data for transcription, and passes it to the local recognition runtime.
5. **Speech recognition** — Whisper handles general multilingual transcription; the separately managed Nava model is used for Persian.
6. **Local language model** — A local `llama-server` process exposes an API on the loopback interface for Note Taker AI features.

The local language model server listens on `127.0.0.1:8765`; it is intended for local application communication, not remote hosting.

## Project structure

The main source directories are organized as follows:

```text
Voca/
├── electron/
│   ├── main.js                 # Electron main process and desktop integration
│   ├── preload.js              # Renderer-safe desktop API
│   ├── nava-download.js        # Persian model download and management
│   ├── whisper.cpp/             # Whisper runtime and model resources
│   ├── llama/                   # Local llama-server runtime resources
│   └── icon.ico
├── src/
│   ├── app/
│   │   ├── page.tsx             # Main application entry
│   │   ├── home/                # Dictation home, history, and model controls
│   │   ├── setup/               # First-run setup flow
│   │   ├── notetaker/            # Note editor and local LLM features
│   │   ├── accessability/        # Shortcut, language, and appearance settings
│   │   └── assets/
│   └── lib/
│       ├── audio.ts              # Audio utilities
│       └── keys.ts               # Keyboard shortcut utilities
├── public/
├── package.json
└── README.md
```

## Privacy and data

Voca is designed to keep core voice and note workflows on the local machine.

- Microphone audio is processed by local speech-recognition runtimes.
- The Note Taker's language model runs locally through `llama-server`.
- The local model API is bound to the loopback address `127.0.0.1`.
- Saved notes and downloaded model files are kept on the user's computer.
- Dictation history can optionally be saved as Markdown files in `Documents/Voca`.
- Optional model downloads require an internet connection. Voca does not need to upload audio or note content to a cloud AI service for the described local workflows.

As with any desktop application, operating-system permissions and local file access are required for features such as microphone capture, keyboard shortcuts, text insertion, and saving files.

## Troubleshooting

### Voca cannot hear the microphone

- Check that Windows has microphone access enabled for desktop applications.
- Confirm that the intended microphone is selected and available.
- Close other applications that may be exclusively using the microphone, then restart Voca.

### Dictation does not start with the shortcut

- Open Voca's settings and check the configured trigger key.
- Complete any requested accessibility or input permissions.
- Check whether another application or system shortcut is intercepting the same key.

### Persian dictation is unavailable

Persian dictation requires the separate Nava model. Open the model section in Voca's settings and download it. Other supported dictation languages can continue to use the standard Whisper model without the Nava download.

### Note Taker AI buttons are unavailable

The Note Taker's AI actions require the Qwen model and the local model server to be ready. Open the Note Taker, download the local AI model if it is missing, and wait for the model status to become ready.

### A model download fails

- Check your internet connection.
- Retry the download.
- Keep enough free disk space for the model.
- Avoid deleting the application's model files while a download is in progress.

## Contributing

Issues, suggestions, and pull requests are welcome.

1. Search the [issue tracker](https://github.com/samShojaiefar/Voca/issues) for an existing report or discussion.
2. Fork the repository.
3. Create a branch for your change.
4. Keep pull requests focused and explain the reason for the change.
5. Test the affected workflow on Windows before submitting.

Please do not include downloaded model binaries or other large generated files in pull requests unless they are specifically required.

## Roadmap

Voca is under active development. Current areas of improvement include:

- Improving transcription speed and accuracy.
- Refining Persian and multilingual dictation.
- Improving model download and management workflows.
- Making local AI note tools more reliable and useful.
- Reducing application size and runtime resource usage.
- Improving accessibility, stability, and the overall desktop experience.

## Technology stack

| Technology | Role |
| --- | --- |
| [Electron](https://www.electronjs.org/) | Windows desktop runtime |
| [Next.js](https://nextjs.org/) | Renderer application and routing |
| [React](https://react.dev/) | UI components |
| [TypeScript](https://www.typescriptlang.org/) | Application and UI logic |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | Local speech recognition |
| [Sherpa-ONNX](https://github.com/k2-fsa/sherpa-onnx) | On-device audio inference dependency |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | Local Qwen model serving |
| [FFmpeg](https://ffmpeg.org/) | Audio tooling |
| [Lucide](https://lucide.dev/) | Icons |
| [Bun](https://bun.sh/) | Package manager and development scripts |
| [Electron Builder](https://www.electron.build/) | Windows packaging |

## License

This repository does not currently contain a license file. Until a license is added, the project should not be assumed to be available for reuse, modification, or redistribution.

---

<p align="center">
  <strong>Voca — Speak naturally. Write effortlessly.</strong>
  <br />
  Built by <a href="https://samshojaiefar.ir/">Sam Shojaiefar</a>.
</p>
