import {
  EVIWebAudioPlayer,
  HumeClient,
  convertBlobToBase64,
  getBrowserSupportedMimeType,
} from "hume";
import type { Role } from "./roles";

export type Speaker = "user" | "assistant" | "system";
export type VoiceState = "idle" | "connecting" | "connected" | "error";

type VoiceCallbacks = {
  onState: (state: VoiceState, detail?: string) => void;
  onMessage: (speaker: Speaker, text: string) => void;
  onMode: (mode: "idle" | "listening" | "thinking" | "speaking" | "offline") => void;
  onEnergy: (value: number) => void;
  onEmotion: (label: string) => void;
};

type ChatSocket = {
  on?: (event: string, handler: (...args: any[]) => void) => void;
  close?: () => void;
  disconnect?: () => void;
  send?: (message: string) => void;
  sendAudioInput?: (input: { data: string }) => void;
  sendUserInput?: (text: string) => void;
  sendSessionSettings?: (settings: Record<string, unknown>) => void;
  tillSocketOpen?: () => Promise<void>;
  readyState?: number;
};

const configId = import.meta.env.VITE_HUME_CONFIG_ID as string | undefined;
const voiceId = import.meta.env.VITE_HUME_VOICE_ID as string | undefined;

export class HumeVoiceController {
  private client: HumeClient | null = null;
  private socket: ChatSocket | null = null;
  private recorder: MediaRecorder | null = null;
  private player: EVIWebAudioPlayer | null = null;
  private state: VoiceState = "idle";
  private opened = false;

  constructor(private callbacks: VoiceCallbacks) {}

  get isConnected() {
    return this.state === "connected";
  }

  async connect(role: Role) {
    if (this.state === "connected" || this.state === "connecting") return;

    this.state = "connecting";
    this.callbacks.onState("connecting", "Requesting Hume access token");
    this.callbacks.onMode("thinking");

    try {
      const token = await this.fetchAccessToken();
      this.client = new HumeClient({ accessToken: token } as ConstructorParameters<typeof HumeClient>[0]);
      this.player = new EVIWebAudioPlayer({ volume: 0.86 });
      this.bindPlayerEvents(this.player);

      const connectOptions: Record<string, unknown> = {
        verboseTranscription: true,
        verbose_transcription: true,
        sessionSettings: this.buildSessionSettings(role),
        session_settings: this.buildSessionSettings(role),
      };
      if (configId) connectOptions.configId = configId;
      if (configId) connectOptions.config_id = configId;

      this.socket = (await this.client.empathicVoice.chat.connect(connectOptions as never)) as unknown as ChatSocket;
      this.bindSocketEvents(role);

      if (typeof this.socket.tillSocketOpen === "function") {
        await this.socket.tillSocketOpen();
      }

      await this.handleOpen(role);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Could not connect to Hume";
      this.callbacks.onState("error", detail);
      this.callbacks.onMode("offline");
      this.cleanup();
      throw error;
    }
  }

  disconnect() {
    this.cleanup();
    this.state = "idle";
    this.callbacks.onState("idle", "Voice disconnected");
    this.callbacks.onMode("idle");
  }

  sendText(text: string) {
    if (!this.socket || this.state !== "connected") return false;
    this.callbacks.onMode("thinking");

    if (typeof this.socket.sendUserInput === "function") {
      this.socket.sendUserInput(text);
      return true;
    }

    if (typeof this.socket.send === "function") {
      this.socket.send(JSON.stringify({ type: "user_input", text }));
      return true;
    }

    return false;
  }

  updateRole(role: Role) {
    if (!this.socket || this.state !== "connected") return;
    this.sendSessionSettings(role);
    this.callbacks.onMessage("system", `Role shifted to ${role.name}.`);
  }

  private async fetchAccessToken() {
    const response = await fetch("/api/hume-token");
    const body = (await response.json()) as { accessToken?: string; error?: string };

    if (!response.ok || !body.accessToken) {
      throw new Error(body.error || "Hume token request failed");
    }

    return body.accessToken;
  }

  private bindSocketEvents(role: Role) {
    const socket = this.socket;
    if (!socket?.on) return;

    socket.on("open", () => {
      void this.handleOpen(role);
    });
    socket.on("message", (message) => {
      void this.handleMessage(message);
    });
    socket.on("error", (error) => {
      const detail = error instanceof Error ? error.message : "Hume socket error";
      this.callbacks.onState("error", detail);
      this.callbacks.onMode("offline");
    });
    socket.on("close", () => {
      this.cleanupRecorder();
      this.cleanupPlayer();
      this.state = "idle";
      this.callbacks.onState("idle", "Voice call ended");
      this.callbacks.onMode("idle");
    });
  }

  private async handleOpen(role: Role) {
    if (this.opened || !this.socket || !this.player) return;
    this.opened = true;

    this.callbacks.onState("connecting", "Opening microphone");
    this.recorder = await this.startAudioCapture(this.socket);
    await this.player.init();
    this.sendSessionSettings(role);

    this.state = "connected";
    this.callbacks.onState("connected", "Live Hume voice connected");
    this.callbacks.onMode("listening");
    this.callbacks.onMessage("system", `${role.name} is listening.`);
  }

  private async startAudioCapture(socket: ChatSocket) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser does not support microphone capture.");
    }

    const mimeTypeResult = getBrowserSupportedMimeType();
    const mimeType = mimeTypeResult.success ? mimeTypeResult.mimeType : "audio/webm";
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = async (event) => {
      if (!event.data.size || !socket.sendAudioInput) return;
      const data = await convertBlobToBase64(event.data);
      socket.sendAudioInput({ data });
    };
    recorder.onerror = () => {
      this.callbacks.onState("error", "Microphone capture failed");
      this.callbacks.onMode("offline");
    };
    recorder.start(80);
    return recorder;
  }

  private async handleMessage(message: any) {
    switch (message?.type) {
      case "chat_metadata":
        this.callbacks.onState("connected", "Session ready");
        break;
      case "user_message":
        this.callbacks.onMode("thinking");
        this.callbacks.onEmotion(this.extractEmotion(message));
        if (!message.interim) this.emitText("user", message);
        break;
      case "assistant_message":
        this.callbacks.onMode("speaking");
        this.emitText("assistant", message);
        break;
      case "audio_output":
        this.callbacks.onMode("speaking");
        this.callbacks.onEnergy(0.55 + Math.random() * 0.35);
        await this.player?.enqueue(message);
        break;
      case "user_interruption":
        this.player?.stop();
        this.callbacks.onMode("listening");
        break;
      case "assistant_end":
        this.callbacks.onEnergy(0.16);
        this.callbacks.onMode("listening");
        break;
      default:
        break;
    }
  }

  private emitText(speaker: Speaker, message: any) {
    const text = this.extractText(message);
    if (text) this.callbacks.onMessage(speaker, text);
  }

  private extractText(message: any) {
    const content =
      message?.message?.content ??
      message?.message?.text ??
      message?.content ??
      message?.text ??
      message?.transcript ??
      "";
    return String(content).trim();
  }

  private extractEmotion(message: any) {
    const scores =
      message?.models?.prosody?.scores ??
      message?.message?.models?.prosody?.scores ??
      message?.prosody?.scores ??
      null;

    if (!scores || typeof scores !== "object") return "listening";

    const [emotion] = Object.entries(scores)
      .filter(([, value]) => typeof value === "number")
      .sort((a, b) => Number(b[1]) - Number(a[1]));

    return emotion?.[0] ? emotion[0].replaceAll("_", " ") : "listening";
  }

  private bindPlayerEvents(player: EVIWebAudioPlayer) {
    const evented = player as unknown as {
      on?: (event: string, handler: (event: CustomEvent) => void) => void;
    };

    evented.on?.("fft", (event) => {
      const fft = event.detail?.fft as Uint8Array | number[] | undefined;
      if (!fft?.length) return;
      const sample = Array.from(fft).slice(0, 24);
      const average = sample.reduce((total, value) => total + Number(value), 0) / sample.length;
      this.callbacks.onEnergy(Math.min(1, average / 110));
    });
    evented.on?.("play", () => this.callbacks.onMode("speaking"));
    evented.on?.("stop", () => this.callbacks.onMode("listening"));
  }

  private sendSessionSettings(role: Role) {
    if (!this.socket) return;
    const settings = this.buildSessionSettings(role);

    if (typeof this.socket.sendSessionSettings === "function") {
      this.socket.sendSessionSettings(settings);
      return;
    }

    if (typeof this.socket.send === "function") {
      this.socket.send(JSON.stringify(settings));
    }
  }

  private buildSessionSettings(role: Role) {
    const settings: Record<string, unknown> = {
      type: "session_settings",
      system_prompt: role.systemPrompt,
      systemPrompt: role.systemPrompt,
      context: {
        type: "persistent",
        text: `Active game persona: ${role.name}. Persona instructions: ${role.systemPrompt}`,
      },
      variables: {
        persona_name: role.name,
        persona_mood: role.mood,
      },
    };

    if (voiceId) {
      settings.voice_id = voiceId;
      settings.voiceId = voiceId;
    }

    return settings;
  }

  private cleanup() {
    this.opened = false;
    this.cleanupRecorder();
    this.cleanupPlayer();

    try {
      this.socket?.disconnect?.();
      this.socket?.close?.();
    } catch {
      // Socket cleanup should never block returning to demo mode.
    }

    this.socket = null;
    this.client = null;
  }

  private cleanupRecorder() {
    if (!this.recorder) return;
    this.recorder.stream.getTracks().forEach((track) => track.stop());
    if (this.recorder.state !== "inactive") this.recorder.stop();
    this.recorder = null;
  }

  private cleanupPlayer() {
    try {
      this.player?.stop();
      this.player?.dispose();
    } catch {
      // Audio disposal can throw when the browser already released the context.
    }
    this.player = null;
  }
}
