# Voca

\<p align="center">   \<strong>Your voice. Your words. Your device.\</strong>   \<br />   A local-first desktop app for voice dictation, live transcription, and AI-powered notes. \</p>

\<p align="center">   \<a href="[https://github.com/samShojaiefar/Voca/releases](https://github.com/samShojaiefar/Voca/releases)">Download\</a> ·   \<a href="[https://github.com/samShojaiefar/Voca/issues](https://github.com/samShojaiefar/Voca/issues)">Report a bug\</a> ·   \<a href="[https://github.com/samShojaiefar/Voca](https://github.com/samShojaiefar/Voca)">GitHub Repository\</a> \</p>

---

## What is Voca?

**Voca** is an open-source desktop voice workspace that turns speech into text and helps you work with your notes — without relying on cloud AI services.

Hold a keyboard shortcut, speak naturally, and let Voca transcribe your words into the application you're using. Or open Note Taker to record longer sessions, organize transcripts, extract tasks, and ask questions about your notes.

Voca uses local speech recognition and AI models, keeping its core processing on your device.

## Features

### 🎙️ Voice Dictation

- **Global push-to-talk** — Start dictating from almost anywhere using a configurable keyboard shortcut.
- **Automatic text insertion** — Send recognized text to your active application.
- **Live feedback** — Follow recording and transcription through the Notch and Island overlays.
- **Multiple languages** — Configure a primary language and an optional secondary language.
- **Quick language switching** — Switch between configured languages with `Ctrl + Shift + L`.
- **Spoken emoji** — Insert supported emojis by saying their names.
- **Dictation history** — Review, copy, and clear recent transcriptions.
- **Markdown history** — Optionally save your dictations as daily Markdown files.

### 🧠 Local Speech Recognition

Voca uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp) to transcribe audio locally.

Available Whisper models:

| Model | Description                                           |
| ----- | ----------------------------------------------------- |
| Tiny  | Lightweight and faster transcription                  |
| Base  | Default balance between speed and accuracy            |
| Small | Larger model for users who prefer recognition quality |

**Persian support:** Voca includes a separate Nava Persian speech model. It is downloaded independently and selected automatically when Persian is the active dictation language.

Models are kept separate from the application installer where applicable, so you don't have to download every optional model upfront.

### 📝 Note Taker

Turn longer recordings into useful, searchable notes.

- **Live transcription** — Record audio and see the transcript as it is processed.
- **Multiple languages** — English, Persian, Arabic, Spanish, French, Italian, and Japanese.
- **Right-to-left support** — Proper text direction for Persian and Arabic.
- **Clean text** — Improve spelling, punctuation, and readability.
- **Extract tasks** — Find action items mentioned in your notes.
- **Shorten notes** — Create concise versions of longer transcripts.
- **Ask about notes** — Ask questions using your current note as context.
- **Local storage** — Keep your notes on your device.
- **Export** — Copy your notes or export them as Markdown.

Note Taker's AI features use **Qwen3-0.6B-Q8_0**, running locally through `llama.cpp`. The model is downloaded separately when needed.

### 🎨 Personalization

- Choose between Notch and Island interface designs.
- Switch between Pixel and Serif fonts.
- Configure your dictation shortcut and language preferences.
- Enable or disable Markdown history.
- Manage optional model downloads.

## Privacy First

Voca is designed around local processing.

- Speech recognition runs using local models.
- Note Taker AI runs through a local `llama-server`.
- The local AI server communicates through `127.0.0.1`.
- Notes and settings are stored locally.
- Dictation history can optionally be saved to `Documents/Voca`.
- No hosted speech-to-text or LLM API is required for the core local workflows.

An internet connection is needed to download Voca and optional model files. Once the required models are available, the corresponding AI features can run locally.

## Download & Install

Voca currently targets Windows desktop.

1. Visit the [Releases page](https://github.com/samShojaiefar/Voca/releases).
2. Download the latest Windows installer.
3. Install and launch Voca.
4. Complete the first-run setup.
5. Configure your language, shortcut, and appearance.
6. Download optional models for the features you want to use.

### Optional Models

| Model                       | Used for          | Download                                      |
| --------------------------- | ----------------- | --------------------------------------------- |
| Whisper Tiny / Base / Small | Voice dictation   | Included according to the build configuration |
| Nava Persian                | Persian dictation | Separately downloadable                       |
| Qwen3-0.6B-Q8_0             | Note Taker AI     | Separately downloadable                       |

The Qwen model is stored in the application's user-data directory, so it can remain available after application updates.

## Development

### Requirements

- Windows (current desktop build target)
- [Git](https://git-scm.com/)
- [Bun](https://bun.sh/)
- A microphone for testing voice features
- The required local Whisper and llama.cpp runtime binaries

### Clone the repository

```bash
git clone https://github.com/samShojaiefar/Voca.git
cd Voca
bun install
```

### Start development

```bash
bun run dev
```

This starts the Next.js development server and launches Electron.

### Available Scripts

| Command                | Description                       |
| ---------------------- | --------------------------------- |
| `bun run dev`          | Start Next.js and Electron        |
| `bun run next:dev`     | Start Next.js only                |
| `bun run electron:dev` | Launch Electron                   |
| `bun run build`        | Build the Next.js application     |
| `bun run start`        | Start the production server       |
| `bun run lint`         | Run ESLint                        |
| `bun run dist`         | Build and package the Windows app |

### Build for Windows

```bash
bun run dist
```

The packaged application is generated in the `dist/` directory.

## How It Works

Voca combines several local components:

| Component       | Responsibility                                                        |
| --------------- | --------------------------------------------------------------------- |
| Electron        | Desktop application, windows, keyboard events, and native integration |
| Next.js & React | Application interface                                                 |
| whisper.cpp     | Local speech recognition                                              |
| Nava            | Persian speech recognition                                            |
| llama.cpp       | Local language model runtime                                          |
| Qwen3-0.6B      | Note Taker AI features                                                |
| FFmpeg          | Audio processing                                                      |

The renderer captures microphone audio and prepares it for transcription. Electron manages local processes and communicates with the frontend through a controlled preload bridge.

## Project Structure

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

## Troubleshooting

**Microphone not working**

- Check Windows microphone privacy permissions.
- Make sure the correct input device is selected.
- Restart Voca if another application is using the microphone.

**Persian transcription is unavailable**

- Download the Nava model from Voca's model settings.
- Make sure the download has completed successfully.

**Note Taker AI is unavailable**

- Check that the Qwen model has been downloaded.
- Wait for the local AI runtime to finish starting.

**Keyboard shortcut not working**

- Check the configured trigger key.
- Make sure another application is not intercepting the shortcut.

**Model download fails**

- Check your internet connection and available disk space.
- Retry the download from the application.

## Contributing

Contributions, bug reports, and suggestions are welcome.

1. Check the [issue tracker](https://github.com/samShojaiefar/Voca/issues).
2. Fork the repository.
3. Create a branch for your changes.
4. Make your changes and test the affected features.
5. Open a pull request with a clear description.

Please avoid committing downloaded model weights, build output, or other large generated files.

## Built With

- [Electron](https://www.electronjs.org/)
- [Next.js](https://nextjs.org/)
- [React](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
- [llama.cpp](https://github.com/ggml-org/llama.cpp)
- [Sherpa-ONNX](https://github.com/k2-fsa/sherpa-onnx)
- [FFmpeg](https://ffmpeg.org/)
- [Lucide](https://lucide.dev/)
- [Bun](https://bun.sh/)

## License

A license file has not been added to the repository yet. Until a license is provided, reuse and redistribution permissions are not granted by default.
