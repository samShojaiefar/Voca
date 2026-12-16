
const TARGET_SAMPLE_RATE = 16000;

export interface AudioEncodingResult {
  wav: ArrayBuffer;
  duration: number;
  samples: number;
  inputSampleRate: number;
  outputSampleRate: number;
}

/**
 * Resamples mono Float32 audio to 16 kHz.
 * OfflineAudioContext uses the browser's native audio resampler.
 */
export async function resampleAudio(
  input: Float32Array,
  inputSampleRate: number,
  outputSampleRate = TARGET_SAMPLE_RATE,
): Promise<Float32Array> {
  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= 0) {
    throw new Error("Invalid input sample rate");
  }

  if (input.length === 0) {
    return new Float32Array(0);
  }

  if (inputSampleRate === outputSampleRate) {
    return new Float32Array(input);
  }

  const outputLength = Math.ceil(
    (input.length * outputSampleRate) / inputSampleRate,
  );

  const offlineContext = new OfflineAudioContext(
    1,
    outputLength,
    outputSampleRate,
  );

  const inputBuffer = offlineContext.createBuffer(
    1,
    input.length,
    inputSampleRate,
  );

  inputBuffer.copyToChannel(input as any, 0);

  const source = offlineContext.createBufferSource();
  source.buffer = inputBuffer;
  source.connect(offlineContext.destination);
  source.start(0);

  const rendered = await offlineContext.startRendering();

  return new Float32Array(rendered.getChannelData(0));
}

/**
 * Converts Float32 samples into signed 16-bit PCM.
 */
export function floatTo16BitPCM(
  samples: Float32Array,
): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);

  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));

    const value =
      sample < 0
        ? sample * 0x8000
        : sample * 0x7fff;

    view.setInt16(i * 2, value, true);
  }

  return buffer;
}

/**
 * Encodes mono PCM16 audio into a standard WAV file.
 */
export function encodeWav(
  pcm: ArrayBuffer,
  sampleRate = TARGET_SAMPLE_RATE,
): ArrayBuffer {
  const channels = 1;
  const bitsPerSample = 16;
  const dataSize = pcm.byteLength;

  const wav = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wav);

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");

  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(
    28,
    sampleRate * channels * (bitsPerSample / 8),
    true,
  );
  view.setUint16(32, channels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);

  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  new Uint8Array(wav, 44).set(new Uint8Array(pcm));

  return wav;
}

/**
 * Combines recorded chunks and creates a 16 kHz mono WAV.
 */
export async function createWavFromChunks(
  chunks: Float32Array[],
  inputSampleRate: number,
): Promise<AudioEncodingResult> {
  const totalLength = chunks.reduce(
    (total, chunk) => total + chunk.length,
    0,
  );

  if (totalLength === 0) {
    throw new Error("No audio samples captured");
  }

  const merged = new Float32Array(totalLength);

  let offset = 0;

  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  const resampled = await resampleAudio(
    merged,
    inputSampleRate,
    TARGET_SAMPLE_RATE,
  );

  const pcm = floatTo16BitPCM(resampled);

  const wav = encodeWav(pcm, TARGET_SAMPLE_RATE);

  return {
    wav,
    duration: resampled.length / TARGET_SAMPLE_RATE,
    samples: resampled.length,
    inputSampleRate,
    outputSampleRate: TARGET_SAMPLE_RATE,
  };
}

/**
 * Sends the finished WAV to Electron through the Voca preload API.
 */
export async function sendAudioToVoca(
  chunks: Float32Array[],
  inputSampleRate: number,
): Promise<boolean> {
  try {
    const result = await createWavFromChunks(
      chunks,
      inputSampleRate,
    );

    if (!result.samples || result.wav.byteLength <= 44) {
      return false;
    }

    const api = (window as any).voca;

    if (typeof api?.sendAudioBuffer !== "function") {
      throw new Error("Voca audio IPC is unavailable");
    }

    api.sendAudioBuffer(result.wav);

    console.log("[Voca] Audio sent:", {
      duration: result.duration.toFixed(2),
      inputSampleRate: result.inputSampleRate,
      outputSampleRate: result.outputSampleRate,
      samples: result.samples,
      wavSize: result.wav.byteLength,
    });

    return true;
  } catch (error) {
    console.error("[Voca] Audio encoding failed:", error);
    return false;
  }
}
