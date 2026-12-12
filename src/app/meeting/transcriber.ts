// -----------------------------------------------------------------------------
// Live speech-to-text for the Meeting page.
//
// This uses the browser's built-in speech recognition. It is the single place
// to swap for an offline engine (whisper.cpp through main.js) if you need one.
// Electron builds often cannot reach the recognition service, which shows up as
// a "network" error below.
// -----------------------------------------------------------------------------

export type Transcriber = {
  start: () => void;
  stop: () => void;
};

type TranscriberOptions = {
  lang: string;
  onText: (text: string) => void;
  onError: (message: string) => void;
};

type SpeechAlternative = { transcript: string };
type SpeechResult = { isFinal: boolean; 0: SpeechAlternative };
type SpeechEvent = {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechResult };
};
type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function errorText(code: string): string {
  if (code === "not-allowed" || code === "service-not-allowed") {
    return "Microphone access was blocked. Allow it in your system settings.";
  }

  if (code === "network") {
    return "Live transcription could not reach its speech service. It needs an internet connection in this app.";
  }

  return `Transcription stopped (${code}).`;
}

export function createTranscriber(
  options: TranscriberOptions,
): Transcriber | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
  };

  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;

  if (!Recognition) return null;

  let wanted = false;
  let current: RecognitionLike | null = null;

  function create(): RecognitionLike {
    const recognition = new Recognition!();

    recognition.lang = options.lang;
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];

        if (result.isFinal) {
          const text = result[0].transcript.trim();

          if (text) options.onText(text);
        }
      }
    };

    recognition.onerror = (event) => {
      // Silence and manual stops are not errors.
      if (event.error === "no-speech" || event.error === "aborted") return;

      wanted = false;
      options.onError(errorText(event.error));
    };

    // Browsers end recognition after a pause, so restart it while recording.
    recognition.onend = () => {
      if (wanted) {
        try {
          recognition.start();
        } catch {}
      }
    };

    return recognition;
  }

  return {
    start() {
      wanted = true;
      current = create();
      current.start();
    },
    stop() {
      wanted = false;
      current?.stop();
      current = null;
    },
  };
}
