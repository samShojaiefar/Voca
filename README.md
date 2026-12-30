# Voca

Voca is a free, open-source voice dictation app for desktop. Hold a shortcut, speak, and Voca types the text into whatever app you're using.

Speech recognition runs on your device. Voca can also send text to an AI model for cleanup, and you choose whether that model runs locally or in the cloud.

## Features

- **Push-to-talk dictation:** Start and stop recording with a shortcut you choose.
- **Automatic text insertion:** Recognized text is pasted or typed into the active app.
- **Multiple languages:** Pick a primary language and an optional second one. Use auto-detect if you prefer.
- **Local models:** Run speech recognition offline with downloadable Whisper, Nava (Persian), and other models.
- **Optional AI cleanup:** Send transcripts through an LLM to fix punctuation, remove filler words, or rewrite text. Works with local servers (such as llama.cpp or Ollama) and OpenAI-compatible APIs.
- **Custom words:** Add names and technical terms so they are recognized correctly.
- **Overlay indicator:** A small on-screen indicator shows when Voca is listening.
- **History:** Review, copy, and delete recent transcriptions.
- **Themes:** Light and dark modes.

## Download

Download the latest installer from the [Releases page](https://github.com/samShojaiefar/Voca/releases).

| Platform | File |
| -------- | ---- |
| Windows  | `Voca_x.y.z_x64-setup.exe` (installer) or `.msi` |
| macOS    | `.dmg` (see note below) |

**macOS note:** Builds are not notarized yet. The first time you open Voca, right-click the app and choose **Open**, or run `xattr -cr /Applications/Voca.app` in Terminal.

## First Run

1. Grant microphone access when asked.
2. On macOS, grant Accessibility and Input Monitoring permissions so Voca can listen for the shortcut and type text.
3. Choose your shortcut and language.
4. Download a speech model from the Models page.
5. Hold the shortcut, speak, and release.

## Build from Source

### Requirements

- [Rust](https://rustup.rs/) (stable)
- [Bun](https://bun.sh/)
- Tauri prerequisites for your OS: see the [Tauri setup guide](https://tauri.app/start/prerequisites/)
- On Windows: Visual Studio Build Tools with the C++ workload
- On macOS: Xcode Command Line Tools

### Steps

```bash
git clone https://github.com/samShojaiefar/Voca.git
cd Voca
git checkout rust-tauri
bun install
bun tauri dev
```

To build an installer:

```bash
bun tauri build
```

Installers are written to `src-tauri/target/release/bundle/`.

To build one format only, pass `--bundles`, for example `bun tauri build --bundles nsis` (Windows) or `bun tauri build --bundles dmg` (macOS).

## Project Structure

```
Voca/
├── src/                 # React frontend (settings, onboarding, overlay)
├── src-tauri/           # Rust backend
│   ├── src/
│   │   ├── audio_toolkit/   # Recording, voice activity detection, resampling
│   │   ├── managers/        # Models, transcription, history, audio
│   │   ├── shortcut/        # Global shortcut handling
│   │   ├── llm_client.rs    # Optional AI post-processing
│   │   └── lib.rs
│   ├── resources/       # Sounds, icons, bundled VAD model
│   └── tauri.conf.json
└── README.md
```

## Models

Speech models are downloaded from inside the app. They are not included in the installer, which keeps the download small.

| Model | Languages | Notes |
| ----- | --------- | ----- |
| Whisper Base | Multilingual | Default. Good balance of speed and accuracy. |
| Nava | Persian | Whisper-based model for Persian. |

Model files are stored in the app data folder and are never uploaded.

## Privacy

- Audio is processed on your device with local models.
- Your transcripts stay on your device unless you turn on AI post-processing with a cloud provider.
- If you use a cloud AI provider, the transcript text (not the audio) is sent to that provider.

## Configuration

Settings are saved in the app data folder:

- Windows: `%APPDATA%\com.voca.desktop\`
- macOS: `~/Library/Application Support/com.voca.desktop/`

## Troubleshooting

- **No text appears:** Check that Voca has microphone permission and that the correct input device is selected.
- **Shortcut does nothing:** Another app may already use the same shortcut. Choose a different one.
- **Model download fails:** Check your internet connection and free disk space, then try again.
- **Installer fails to build:** Make sure the Tauri prerequisites for your OS are installed.

## Contributing

Bug reports, feature requests, and pull requests are welcome. Please open an issue before starting large changes.

1. Fork the repository.
2. Create a branch for your change.
3. Test the affected features.
4. Open a pull request with a clear description.

Do not commit model files, build output, or other large generated files.

## Acknowledgments

Voca is based on [Handy](https://github.com/cjpais/Handy) by CJ Pais, which is also MIT licensed. Thanks to the authors of [Tauri](https://tauri.app/), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), and [llama.cpp](https://github.com/ggml-org/llama.cpp).

## License

MIT. See [LICENSE](LICENSE).