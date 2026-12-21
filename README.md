# Voca

<p align="center">
  <strong>Your voice. Your words. Your device.</strong>
  <br />
  A local-first desktop app for voice dictation, live transcription, and AI-assisted notes.
</p>

<p align="center">
  <a href="https://github.com/samShojaiefar/Voca/releases">Download Voca</a>
  ·
  <a href="https://github.com/samShojaiefar/Voca/issues">Report an issue</a>
  ·
  <a href="https://github.com/samShojaiefar/Voca">Repository</a>
</p>

---

## Overview

Voca is a desktop voice workspace built with Electron, Next.js, and local AI runtimes.

Use a keyboard shortcut to dictate into the app you're already working in, or open Note Taker to record longer sessions and turn the transcript into useful notes. Speech recognition and note-assistance models run on your computer; model downloads are separate from the application installer.

**Voca is designed for local processing.** It does not depend on a hosted speech-to-text API or a hosted LLM API for its core dictation and Note Taker AI features. An internet connection is needed when downloading the application or optional model files.

## Features

### Voice dictation

- **Global keyboard shortcut** — Start and stop dictation without switching windows.
- **Text insertion** — Send the transcription to the currently active application.
- **Notch and Island interface** — See recording and transcription feedback in a compact desktop overlay.
- **Configurable languages** — Use automatic language detection or choose a primary language and an optional secondary language.
- **Quick language switching** — When two languages are configured, switch between them with `Ctrl + Shift + L`.
- **Sticky recording mode** — Toggle recording with the configured trigger instead of holding it.
- **Dictation history** — Review, copy, and clear recent transcriptions.
- **Optional Markdown archive** — Save dictations into daily Markdown files under `Documents/Voca`.
- **Spoken emoji** — Say supported emoji names while dictating to insert the matching emoji.

### Local speech recognition

Voca uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp) for local speech recognition.

Available Whisper model choices:

| Model | Intended use |
| --- | --- |
| Tiny `ggml-tiny-q5_1.bin` | Faster inference with a smaller model |
| Base `ggml-base-q5_1.bin` | Default balance of speed and recognition quality |
| Small `ggml-small.bin` | Larger model for users who prefer recognition quality |

Persian dictation uses the separate **Nava** Persian model. Voca selects Nava automatically when Persian is the active dictation language; other languages use the selected Whisper model.

The Nava model is downloaded separately and can be managed from the app. It is not required for other dictation languages.

### Note Taker

Note Taker is designed for longer recordings and working with transcripts.

- **Live transcription** — Record from the microphone and see the transcript appear as audio segments are processed.
- **Language selection** — Automatic detection or manual selection for English, Persian, Arabic, Spanish, French, Italian, and Japanese.
- **RTL support** — Persian and Arabic notes use right-to-left text direction.
- **Local notes** — Create, save, reopen, and delete notes on your device.
- **Clean** — Improve spelling, punctuation, and readability while preserving the original meaning.
- **Extract tasks** — Find explicitly mentioned action items without intentionally inventing assignments.
- **Shorten** — Create a concise version of a longer note.
- **Ask about a note** — Ask questions using the current note as context.
- **Export and copy** — Copy note text or export it as Markdown.

Note Taker AI features use **Qwen3-0.6B-Q8_0** through a local `llama-server` process. The model is downloaded separately and is not included in the installer.

### Personalization

- Choose the **Notch** or **Island** design.
- Choose the **Pixel** or **Serif** display font.
- Configure the dictation trigger and language preferences.
- Enable or disable Markdown history files.
- Download, cancel, or remove optional model files.

## Download

Voca's current packaged release target is Windows.

1. Visit the [GitHub Releases](https://github.com/samShojaiefar/Voca/releases) page.
2. Download the latest Windows installer.
3. Install and launch Voca.
4. Complete the first-run setup.
5. Choose your shortcut, language preferences, interface design, and font.
6. Download optional models for the features and languages you plan to use.

### Model downloads

| Model | Feature | How it is installed |
| --- | --- | --- |
| Whisper Tiny / Base / Small | General dictation | Whisper runtime and configured model resources are packaged with the app build |
| Nava Persian | Persian dictation | Downloaded separately from the app |
| Qwen3-0.6B-Q8_0 GGUF | Note Taker AI | Downloaded separately when requested in Note Taker |

Optional model downloads show their progress and can be cancelled. The Qwen model is stored in the application's user-data directory so it can remain available across app updates. Keep enough free disk space for the model you choose.

## Development

### Requirements

- Windows is the current installer/build target.
- [Git](https://git-scm.com/)
- [Bun](https://bun.sh/)
- A microphone for testing dictation and Note Taker recording.
- The Whisper and llama.cpp runtime binaries expected by the project.

Voca includes native dependencies and platform-specific executables. The packaged desktop workflow is currently focused on Windows.

### Clone and install

```bash
git clone https://github.com/samShojaiefar/Voca.git
cd Voca
bun install
```

### Run locally

```bash
bun run dev
```

This starts the Next.js development server and launches Electron when the local server is ready.

### Scripts

| Command | Description |
| --- | --- |
| `bun run dev` | Run Next.js and Electron together |
| `bun run next:dev` | Run only the Next.js development server |
| `bun run electron:dev` | Launch Electron after the local server is ready |
| `bun run build` | Build the Next.js application |
| `bun run start` | Start the Next.js production server |
| `bun run lint` | Run ESLint |
| `bun run dist` | Build and package the Windows application |

### Build the Windows app

```bash
bun run dist
```

Electron Builder writes the packaged output to `dist/`.

The build configuration includes the Electron application, exported frontend, native dependencies, Whisper runtime/model resources, and llama-server runtime files. The Qwen GGUF model is excluded from the installer and downloaded separately by the app.

## How it works

Voca is made up of several parts:

1. **Next.js renderer** — Provides setup, dictation, settings, history, and Note Taker interfaces.
2. **Electron main process** — Manages desktop windows, global keyboard events, IPC, local processes, configuration, and file operations.
3. **Electron preload** — Exposes the limited `window.voca` bridge used by the renderer.
4. **Audio capture** — The renderer captures microphone audio and prepares mono 16 kHz WAV data for transcription.
5. **Whisper runtime** — The Electron process invokes the local whisper.cpp executable for speech recognition.
6. **Nava model manager** — Downloads and manages the optional Persian speech model.
7. **Local LLM runtime** — Starts `llama-server` and communicates with it through `127.0.0.1:8765` for Note Taker AI features.

The local LLM server is bound to the loopback interface. It is intended for communication between Voca's own processes, not for remote access.

## Project structure

The main parts of the repository are organized like this:

```text
Voca/
├── electron/
│   ├── main.js
│   ├── preload.js
│   ├── nava-download.js
│   ├── whisper.cpp/
│   ├── llama/
│   └── icon.ico
├── src/
│   ├── app/
│   │   ├── home/
│   │   ├── setup/
│   │   ├── notetaker/
│   │   └── accessability/
│   └── lib/
├── public/
├── package.json
└── README.md
```

## Local data and privacy

Voca's core dictation and Note Taker AI processing is designed to happen on the device.

- Microphone audio for dictation and Note Taker transcription is passed to local speech-recognition runtimes.
- Note Taker AI requests are sent to the local `llama-server` process.
- The local LLM endpoint uses `127.0.0.1`, rather than a public network host.
- Notes and application settings are stored locally.
- Dictation history is kept in the app and can optionally be written to Markdown files in `Documents/Voca`.
- Model downloads require an internet connection. Audio and note content do not need to be sent to a hosted AI API for the local workflows described above.

You remain responsible for managing local files, backups, and operating-system permissions.

## Troubleshooting

### The microphone is not detected

- Check Windows microphone privacy settings.
- Confirm the correct input device is selected and working.
- Close other applications that may be using the microphone, then restart Voca.

### The keyboard shortcut does not work

- Check the configured trigger key in Voca's settings.
- Make sure another application is not intercepting the same shortcut.
- On systems that request them, grant the required accessibility or input-monitoring permissions.

### Persian transcription is unavailable

Persian dictation requires the separate Nava model. Open Voca's model settings and download it. Other languages can continue using the selected Whisper model.

### Note Taker AI is unavailable

The Qwen model and local `llama-server` must both be available. Open Note Taker, download the model if it is missing, and wait until the local AI status reports that it is ready.

### A model download fails

- Check your internet connection.
- Retry the download.
- Check that there is enough free disk space.
- Do not manually remove a model file while its download is running.

### The packaged app cannot start a local runtime

Check that the runtime files are present in the packaged `resources` directory. For local development, verify the expected Whisper and llama-server binaries exist in the paths configured by `electron/main.js`.

## Contributing

Issues, bug reports, and focused pull requests are welcome.

1. Check the [issue tracker](https://github.com/samShojaiefar/Voca/issues) before opening a duplicate report.
2. Fork the repository and create a branch for your change.
3. Keep changes focused and explain the motivation.
4. Test the affected workflow, especially on Windows.
5. Avoid committing downloaded model weights, build output, or other large generated files.

## Technology

- [Electron](https://www.electronjs.org/)
- [Next.js](https://nextjs.org/)
- [React](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
- [llama.cpp](https://github.com/ggml-org/llama.cpp)
- [Sherpa-ONNX](https://github.com/k2-fsa/sherpa-onnx) (dependency)
- [FFmpeg](https://ffmpeg.org/)
- [Lucide](https://lucide.dev/)
- [Bun](https://bun.sh/)

## License

This repository currently has no license file. Unless a license is added, do not assume that the code may be reused, modified, or redistributed.
