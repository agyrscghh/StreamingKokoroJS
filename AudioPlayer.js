import { updateProgress } from "./updateProgress.js";

const SAMPLE_RATE = 24000;

export class AudioPlayer {
  constructor(worker) {
    this.audioContext = null;
    this.audioQueue = [];
    this.rawChunks = [];
    this.isPlaying = false;
    this.worker = worker;
    this.totalAudioChunks = 0;
    this.processedAudioChunks = 0;
    this.currentSource = null;
    this.currentAudioUrl = null;
    this.playerContainer = null;
  }

  setTotalChunks(totalChunks) {
    this.totalAudioChunks = totalChunks;
    this.processedAudioChunks = 0;
    this.audioQueue = [];
    this.rawChunks = [];
    this.isPlaying = false;
    this.showGeneratingStatus(0, totalChunks);
    updateProgress(0, `Generating audio (0/${totalChunks})...`);
  }

  async queueAudio(audioData) {
    const floatData = new Float32Array(audioData);
    this.rawChunks.push(floatData);
    this.processedAudioChunks++;

    const percent =
      this.totalAudioChunks > 0
        ? Math.min(100, Math.round((this.processedAudioChunks / this.totalAudioChunks) * 100))
        : 0;

    updateProgress(
      percent,
      this.totalAudioChunks > 0
        ? `Generating audio (${this.processedAudioChunks}/${this.totalAudioChunks})...`
        : `Generating audio (part ${this.processedAudioChunks})...`
    );

    this.showGeneratingStatus(this.processedAudioChunks, this.totalAudioChunks);

    // Only auto-finish if we KNOW the exact total chunk count and reached it
    if (this.totalAudioChunks > 0 && this.processedAudioChunks >= this.totalAudioChunks) {
      this.finish();
    }
  }

  finish() {
    if (this.rawChunks.length === 0) return;
    this.buildAndShowPlayer();
    updateProgress(100, "Ready to play!");
    this.worker.postMessage({ type: "playback_complete" });
    if (this.onPlaybackComplete) {
      this.onPlaybackComplete();
    }
  }

  showGeneratingStatus(done, total) {
    this.ensurePlayerContainer();
    this.playerContainer.style.display = "flex";
    const statusText = this.playerContainer.querySelector("#efl-status-text");
    const downloadLink = this.playerContainer.querySelector("#efl-download");
    const audioEl = this.playerContainer.querySelector("#efl-audio");

    const secondsReady = Math.round(
      this.rawChunks.reduce((sum, c) => sum + c.length, 0) / SAMPLE_RATE
    );

    statusText.textContent =
      total > 0
        ? `⏳ Generating part ${done} of ${total} (${secondsReady}s buffered)...`
        : `⏳ Generating part ${done} (${secondsReady}s buffered)...`;
    statusText.style.color = "#93c5fd";
    downloadLink.style.display = "none";
    audioEl.style.display = "none";
  }

  buildAndShowPlayer() {
    const totalLength = this.rawChunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const merged = new Float32Array(totalLength);
    let offset = 0;
    for (const chunk of this.rawChunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const wavBlob = this.encodeWAV(merged, SAMPLE_RATE);
    if (this.currentAudioUrl) {
      URL.revokeObjectURL(this.currentAudioUrl);
    }
    this.currentAudioUrl = URL.createObjectURL(wavBlob);

    this.ensurePlayerContainer();
    this.playerContainer.style.display = "flex";

    const statusText = this.playerContainer.querySelector("#efl-status-text");
    const audioEl = this.playerContainer.querySelector("#efl-audio");
    const downloadLink = this.playerContainer.querySelector("#efl-download");

    statusText.textContent = "● Voiceover Ready — Click Play to Listen";
    statusText.style.color = "#38bdf8";

    audioEl.style.display = "block";
    audioEl.src = this.currentAudioUrl;
    audioEl.load();

    downloadLink.style.display = "inline-block";
    downloadLink.href = this.currentAudioUrl;
    downloadLink.download = `echofree-lab-${Date.now()}.wav`;
  }

  ensurePlayerContainer() {
    if (this.playerContainer) return;

    const container = document.createElement("div");
    container.id = "efl-player-box";
    container.style.cssText = `
      display: none;
      flex-direction: column;
      gap: 10px;
      margin: 14px 20px 0;
      padding: 14px 16px;
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.92);
      border: 1px solid rgba(59, 130, 246, 0.35);
    `;

    container.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span id="efl-status-text" style="font-size:12.5px;font-weight:600;color:#38bdf8;">
          ● Voiceover Ready — Click Play to Listen
        </span>
        <a id="efl-download" href="#" download="echofree-lab.wav"
           style="font-size:12px;font-weight:600;color:#f8fafc;background:#2563eb;padding:6px 12px;border-radius:8px;text-decoration:none;">
          ↓ Download WAV
        </a>
      </div>
      <audio id="efl-audio" controls style="width:100%;height:38px;"></audio>
    `;

    const footer = document.querySelector(".canvas-footer");
    if (footer && footer.parentNode) {
      footer.parentNode.insertBefore(container, footer);
    } else {
      document.body.appendChild(container);
    }

    this.playerContainer = container;
  }

  clearPlayerUI() {
    if (this.playerContainer) {
      const audioEl = this.playerContainer.querySelector("#efl-audio");
      if (audioEl) {
        audioEl.pause();
        audioEl.currentTime = 0;
      }
      this.playerContainer.style.display = "none";
    }
  }

  encodeWAV(samples, sampleRate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    const writeString = (offset, string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };

    writeString(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, samples.length * 2, true);

    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }

    return new Blob([buffer], { type: "audio/wav" });
  }

  playQueue() {}
  stop() {
    this.isPlaying = false;
    this.audioQueue = [];
    this.rawChunks = [];
    this.clearPlayerUI();
  }
  close() {
    if (this.currentAudioUrl) {
      URL.revokeObjectURL(this.currentAudioUrl);
    }
    if (this.audioContext) {
      this.audioContext.close();
    }
  }
}
