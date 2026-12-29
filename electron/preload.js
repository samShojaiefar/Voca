const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("voca", {
  // -------------------------------------------------------
  // Existing notch listener
  // -------------------------------------------------------

  onAltState: (callback) => {
    ipcRenderer.on("alt-state", (_event, isDown) => {
      callback(isDown);
    });
  },

  // -------------------------------------------------------
  // Wikipedia card: mouse capture and opening links
  // -------------------------------------------------------

  setMouseCapture: (capture) => {
    ipcRenderer.send("voca:mouse-capture", !!capture);
  },

  openExternal: (url) => {
    ipcRenderer.send("voca:open-external", url);
  },

  // -------------------------------------------------------
  // Clipboard (Note Taker Copy buttons)
  // -------------------------------------------------------

  copyText: (text) => ipcRenderer.invoke("copy-text", text),

  // -------------------------------------------------------
  // Config
  // -------------------------------------------------------

  getKeyOptions: () => ipcRenderer.invoke("get-key-options"),

  getConfig: () => ipcRenderer.invoke("get-config"),

  setTriggerKey: (keyId) => ipcRenderer.invoke("set-trigger-key", keyId),

  // Sticky mode: tap once to start recording, tap again to stop
  setStickyMode: (on) => ipcRenderer.invoke("set-sticky-mode", on),

  getModelOptions: () => ipcRenderer.invoke("get-model-options"),

  startDictationTest: () => ipcRenderer.invoke("start-dictation-test"),

  getLanguageOptions: () => ipcRenderer.invoke("get-language-options"),

  setLanguagePrefs: (primary, secondary) =>
    ipcRenderer.invoke("set-language-prefs", primary, secondary),

  // -------------------------------------------------------
  // Permissions (macOS) and setup window
  // -------------------------------------------------------
  getPermissionStatus: () => ipcRenderer.invoke("get-permission-status"),

  openAccessibilitySettings: () =>
    ipcRenderer.invoke("open-accessibility-settings"),

  openInputMonitoringSettings: () =>
    ipcRenderer.invoke("open-input-monitoring-settings"),

  closeSetupWindow: () => {
    ipcRenderer.send("close-setup-window");
  },

  // Save the name asked in setup (used in email sign-offs)
  setUserName: (name) => ipcRenderer.invoke("set-user-name", name),

  setModel: (modelId) => ipcRenderer.invoke("set-model", modelId),

  finishSetup: (keyId, modelId) =>
    ipcRenderer.invoke("finish-setup", keyId, modelId),

  // -------------------------------------------------------
  // Keyboard capture
  // -------------------------------------------------------

  startKeyCapture: (callback) => {
    const handler = (_event, key) => {
      callback(key);
    };

    ipcRenderer.on("key-detected", handler);

    ipcRenderer.send("start-key-capture");

    return () => {
      ipcRenderer.removeListener("key-detected", handler);

      ipcRenderer.send("stop-key-capture");
    };
  },

  stopKeyCapture: () => {
    ipcRenderer.send("stop-key-capture");
  },

  // -------------------------------------------------------
  // Whisper transcription result
  // -------------------------------------------------------

  onTranscriptionResult: (callback) => {
    const handler = (_event, text) => {
      callback(text);
    };

    ipcRenderer.on("transcription-result", handler);

    return () => {
      ipcRenderer.removeListener("transcription-result", handler);
    };
  },

  // -------------------------------------------------------
  // Send a recorded WAV (ArrayBuffer) to main for whisper.cpp
  // transcription. Recording itself happens in the renderer via
  // getUserMedia — no sox/mic dependency.
  // -------------------------------------------------------

  sendAudioBuffer: (arrayBuffer) => {
    ipcRenderer.send("audio-recorded", arrayBuffer);
  },

  // -------------------------------------------------------
  // Note Taker / Meeting recording: send a WAV, get the transcript back
  // for this window only (nothing is pasted or saved to history).
  // -------------------------------------------------------

  transcribeMeetingAudio: (id, arrayBuffer) => {
    ipcRenderer.send("meeting-audio", id, arrayBuffer);
  },

  // Speaker detection (Note Taker): whole-recording WAV in, speaker turns out
  diarizeMeetingAudio: (id, arrayBuffer) => {
    ipcRenderer.send("meeting-diarize", id, arrayBuffer);
  },

  onMeetingSpeakers: (callback) => {
    const handler = (_event, id, turns) => {
      callback(id, turns);
    };

    ipcRenderer.on("meeting-speakers", handler);

    return () => {
      ipcRenderer.removeListener("meeting-speakers", handler);
    };
  },

  setSpeakerDetection: (on) => ipcRenderer.invoke("set-speaker-detection", on),

  onMeetingTranscript: (callback) => {
    const handler = (_event, id, text) => {
      callback(id, text);
    };

    ipcRenderer.on("meeting-transcript", handler);

    return () => {
      ipcRenderer.removeListener("meeting-transcript", handler);
    };
  },

  // -------------------------------------------------------
  // Local AI model download (Note Taker)
  // -------------------------------------------------------

  getLocalAiStatus: () => ipcRenderer.invoke("get-local-ai-status"),

  downloadLocalAi: () => ipcRenderer.invoke("download-local-ai"),

  cancelLocalAiDownload: () => ipcRenderer.invoke("cancel-local-ai-download"),

  deleteLocalAiModel: () => ipcRenderer.invoke("delete-local-ai-model"),

  // -------------------------------------------------------
  // Persian (Nava) model: separate on-demand download
  // -------------------------------------------------------

  setAiModel: (id) => ipcRenderer.invoke("set-ai-model", id),

  getSpeechModels: () => ipcRenderer.invoke("get-speech-models"),

  speechModelAction: (id, action) =>
    ipcRenderer.invoke("speech-model-action", id, action),

  getNavaStatus: () => ipcRenderer.invoke("get-nava-status"),

  downloadNava: () => ipcRenderer.invoke("download-nava"),

  cancelNavaDownload: () => ipcRenderer.invoke("cancel-nava-download"),

  deleteNavaModel: () => ipcRenderer.invoke("delete-nava-model"),

  // -------------------------------------------------------
  // Notch notices (e.g. Persian model not downloaded)
  // -------------------------------------------------------

  onNotchMessage: (callback) => {
    const handler = (_event, msg) => {
      callback(msg);
    };

    ipcRenderer.on("notch-message", handler);

    return () => {
      ipcRenderer.removeListener("notch-message", handler);
    };
  },

  // -------------------------------------------------------
  // Accounts (main page)
  // -------------------------------------------------------

  getAccounts: () => ipcRenderer.invoke("get-accounts"),

  addAccount: (data) => ipcRenderer.invoke("add-account", data),

  updateAccount: (id, patch) =>
    ipcRenderer.invoke("update-account", id, patch),

  removeAccount: (id) => ipcRenderer.invoke("remove-account", id),

  setActiveAccount: (id) => ipcRenderer.invoke("set-active-account", id),

  openSetupWindow: () => {
    ipcRenderer.send("open-setup-window");
  },

  resetSetup: () => ipcRenderer.invoke("reset-setup"),

  // -------------------------------------------------------
  // Dictation history (main page)
  // -------------------------------------------------------

  getHistory: () => ipcRenderer.invoke("get-history"),

  clearHistory: () => ipcRenderer.invoke("clear-history"),

  setSaveHistory: (on) => ipcRenderer.invoke("set-save-history", on),

  openHistoryFolder: () => ipcRenderer.invoke("open-history-folder"),

  onHistoryUpdated: (callback) => {
    const handler = (_event, list) => {
      callback(list);
    };

    ipcRenderer.on("history-updated", handler);

    return () => {
      ipcRenderer.removeListener("history-updated", handler);
    };
  },
});