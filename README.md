# Voca

**Your voice. Your words. Your device.**

Voca is an open-source, Windows-focused desktop voice-to-text and note-taking app. It lets you dictate naturally, turn speech into text, and work with your notes using local AI tools — with privacy and on-device processing at its core.

Instead of sending your recordings to a cloud transcription service, Voca runs speech recognition locally with [Whisper](https://github.com/ggml-org/whisper.cpp).

[**Repository**](https://github.com/samShojaiefar/Voca) · [**Releases**](https://github.com/samShojaiefar/Voca/releases) · [**Report a bug**](https://github.com/samShojaiefar/Voca/issues)

---

## Features

- **Voice-to-text** — Turn spoken words into text with locally running speech-recognition models.
- **Push-to-talk dictation** — Hold your configured shortcut to record and transcribe; use the resulting text in your workflow.
- **Multilingual transcription** — Choose a language or use the available automatic language detection options supported by the selected model.
- **Local-first processing** — Audio transcription runs on your device; Voca does not require a cloud speech-to-text API.
- **Note Taker** — Capture and organize notes locally.
- **AI-assisted notes** — Use local text tools to clean up text, summarize content, and extract tasks.
- **Customizable setup** — Configure your microphone, shortcut, language, and transcription model.
- **Desktop experience** — A lightweight desktop interface built with Electron and Next.js.

> **Model note:** Transcription and local AI features depend on the models installed and selected in Voca. Model size affects download size, memory use, speed, and accuracy.

## Privacy

Voca is built around keeping your data on your device.

- Speech recognition is performed locally using installed models.
- Your audio does not need to be uploaded to a cloud transcription API.
- Notes and app data are stored locally by the application.
- Some setup or model-download steps may require an internet connection. Once the required files are available, supported features can run offline.

## Download

Download the latest Windows build from the [GitHub Releases](https://github.com/samShojaiefar/Voca/releases) page.

After installing:

1. Open Voca.
2. Follow the setup flow and grant microphone access.
3. Choose your preferred shortcut, language, and available model.
4. Finish setup and start dictating.

The first run may require downloading or installing model files. The required storage and memory depend on the models you choose.

## Development

### Requirements

- Windows
- [Bun](https://bun.sh/) (recommended package manager)
- [Git](https://git-scm.com/)
- A working microphone for testing voice input

### Clone the repository

```bash
git clone https://github.com/samShojaiefar/Voca.git
cd Voca
```

### Install dependencies

```bash
bun install
```

### Run in development

```bash
bun run dev
```

This starts the Next.js development server and launches the Electron app.

### Build the application

```bash
bun run build
```

### Package for Windows

```bash
bun run dist
```

The packaged application and installer are generated in the `dist` directory by Electron Builder.

> **Note:** Voca uses native and platform-specific components for desktop input and local inference. The development and packaging workflow is currently focused on Windows.

## Tech stack

| Technology | Purpose |
| --- | --- |
| [Electron](https://www.electronjs.org/) | Desktop runtime |
| [Next.js](https://nextjs.org/) | Application UI and routing |
| [React](https://react.dev/) | UI components |
| [TypeScript](https://www.typescriptlang.org/) | Type-safe application logic |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | Local speech recognition |
| [Sherpa-ONNX](https://github.com/k2-fsa/sherpa-onnx) | On-device speech and audio inference support |
| [FFmpeg](https://ffmpeg.org/) | Audio processing |
| [Lucide](https://lucide.dev/) | Icons |

## Project structure

A quick overview of the main parts of the codebase:

```text
Voca/
├── electron/          # Electron main process, preload and native integrations
│   ├── main.js
│   ├── preload.js
│   ├── whisper.cpp/   # Whisper runtime and model directory
│   └── llama/         # Local LLM runtime resources
├── src/
│   ├── app/           # Next.js application routes and UI
│   └── lib/           # Shared application utilities
├── public/            # Static assets
├── package.json
└── README.md
```

## Contributing

Contributions, bug reports, and ideas are welcome.

1. Check the [existing issues](https://github.com/samShojaiefar/Voca/issues) before opening a new one.
2. Fork the repository and create a branch for your change.
3. Keep changes focused and test them locally.
4. Open a pull request with a clear description of what changed.

If you find Voca useful, consider giving the project a ⭐ on GitHub.

## Roadmap

Voca is actively evolving. Areas of ongoing improvement include:

- Improving transcription speed and accuracy.
- Expanding language and model choices.
- Making model downloads and management easier.
- Improving local AI workflows for notes and text.
- Refining the desktop experience and resource usage.

## License

No license is currently specified in this repository. Until a license is added, all rights are reserved by the copyright holder; please do not assume the code is available for reuse, modification, or redistribution.

---

<p align="center">
  <strong>Voca — Speak naturally. Write effortlessly.</strong>
</p>
