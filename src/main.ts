import "./styles.css";
import { AvatarScene, type AvatarMode } from "./avatar";
import { HumeVoiceController, type Speaker } from "./humeVoice";
import { getRole, roles, type Role, type RoleId } from "./roles";

type ChatMessage = {
  id: number;
  speaker: Speaker;
  label: string;
  text: string;
};

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
  throw new Error("App root not found");
}

app.innerHTML = `
  <main class="game-shell">
    <section class="stage" id="stage" aria-label="AI avatar stage">
      <canvas class="avatar-canvas" id="avatar-canvas"></canvas>
      <div class="stage-topbar">
        <div>
          <p class="eyebrow">Prototype</p>
          <h1>Persona Voice Arena</h1>
        </div>
        <div class="status-pill" id="status-pill">
          <span class="status-dot"></span>
          <span id="status-text">Demo mode</span>
        </div>
      </div>
      <div class="stage-readout">
        <span id="role-readout">The Challenger</span>
        <span id="emotion-readout">idle</span>
      </div>
    </section>

    <aside class="control-panel" aria-label="Conversation controls">
      <section class="role-section">
        <div class="section-heading">
          <p class="eyebrow">Role</p>
          <h2>Pick the AI persona</h2>
        </div>
        <div class="role-list" id="role-list"></div>
      </section>

      <section class="voice-section">
        <button class="primary-action" id="voice-button" type="button">
          <span class="button-icon">●</span>
          <span>Start Hume Voice</span>
        </button>
        <button class="secondary-action" id="reset-button" type="button">
          <span>Reset Round</span>
        </button>
      </section>

      <section class="starter-section">
        <div class="starter-list" id="starter-list"></div>
      </section>

      <section class="chat-log" id="chat-log" aria-live="polite"></section>

      <form class="composer" id="composer">
        <textarea
          id="message-input"
          name="message"
          rows="2"
          placeholder="Type a line, or start voice and talk..."
          autocomplete="off"
        ></textarea>
        <button class="send-button" type="submit" aria-label="Send message">
          <span>Send</span>
        </button>
      </form>
    </aside>
  </main>
`;

const stage = mustFind<HTMLElement>("#stage");
const canvas = mustFind<HTMLCanvasElement>("#avatar-canvas");
const roleList = mustFind<HTMLDivElement>("#role-list");
const starterList = mustFind<HTMLDivElement>("#starter-list");
const chatLog = mustFind<HTMLElement>("#chat-log");
const composer = mustFind<HTMLFormElement>("#composer");
const messageInput = mustFind<HTMLTextAreaElement>("#message-input");
const voiceButton = mustFind<HTMLButtonElement>("#voice-button");
const resetButton = mustFind<HTMLButtonElement>("#reset-button");
const statusText = mustFind<HTMLSpanElement>("#status-text");
const statusPill = mustFind<HTMLDivElement>("#status-pill");
const roleReadout = mustFind<HTMLSpanElement>("#role-readout");
const emotionReadout = mustFind<HTMLSpanElement>("#emotion-readout");

let activeRole: Role = getRole("challenger");
let messageId = 0;
let messages: ChatMessage[] = [];
let localVoiceUtterance: SpeechSynthesisUtterance | null = null;
let activeRoleUserTurns = 0;

const avatar = new AvatarScene(canvas, stage);
avatar.setRole(activeRole);

const humeVoice = new HumeVoiceController({
  onState: (state, detail) => {
    setStatus(state === "connected" ? "Live voice" : state === "connecting" ? "Connecting" : "Demo mode", state);
    if (detail && state === "error") addMessage("system", detail);
    updateVoiceButton();
  },
  onMessage: (speaker, text) => addMessage(speaker, text),
  onMode: (mode) => setAvatarMode(mode),
  onEnergy: (value) => avatar.setEnergy(value),
  onEmotion: (label) => {
    emotionReadout.textContent = label;
  },
});

renderRoles();
resetRound();
bindEvents();

function mustFind<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

function bindEvents() {
  roleList.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-role-id]");
    if (!button) return;

    activeRole = getRole(button.dataset.roleId as RoleId);
    activeRoleUserTurns = 0;
    avatar.setRole(activeRole);
    roleReadout.textContent = activeRole.name;
    renderRoles();
    renderStarters();
    addMessage("assistant", activeRole.opening);

    if (humeVoice.isConnected) humeVoice.updateRole(activeRole);
  });

  starterList.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-starter]");
    if (!button) return;
    const starter = button.dataset.starter?.trim();
    if (!starter) return;
    messageInput.value = "";
    submitUserText(starter);
    messageInput.focus();
  });

  composer.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = messageInput.value.trim();
    if (!text) return;
    messageInput.value = "";
    submitUserText(text);
  });

  voiceButton.addEventListener("click", () => {
    void toggleVoice();
  });

  resetButton.addEventListener("click", () => {
    resetRound();
  });

  window.addEventListener("beforeunload", () => {
    humeVoice.disconnect();
    avatar.destroy();
  });
}

function renderRoles() {
  roleList.innerHTML = roles
    .map(
      (role) => `
        <button
          class="role-button ${role.id === activeRole.id ? "active" : ""}"
          type="button"
          data-role-id="${role.id}"
          style="--accent: ${role.accent}"
        >
          <span class="role-swatch"></span>
          <span>
            <strong>${role.shortName}</strong>
            <small>${role.mood}</small>
          </span>
        </button>
      `,
    )
    .join("");
}

function renderStarters() {
  starterList.innerHTML = activeRole.starterPrompts
    .map(
      (starter) => `
        <button class="starter-chip" type="button" data-starter="${escapeAttribute(starter)}">
          ${starter}
        </button>
      `,
    )
    .join("");
}

function renderMessages() {
  chatLog.innerHTML = messages
    .map(
      (message) => `
        <article class="message ${message.speaker}">
          <span class="message-speaker">${escapeHtml(message.label)}</span>
          <p>${escapeHtml(message.text)}</p>
        </article>
      `,
    )
    .join("");
  chatLog.scrollTop = chatLog.scrollHeight;
}

function resetRound() {
  window.speechSynthesis?.cancel();
  localVoiceUtterance = null;
  messages = [];
  messageId = 0;
  activeRoleUserTurns = 0;
  roleReadout.textContent = activeRole.name;
  emotionReadout.textContent = "idle";
  addMessage("assistant", activeRole.opening);
  renderStarters();
  setStatus(humeVoice.isConnected ? "Live voice" : "Demo mode", humeVoice.isConnected ? "connected" : "idle");
  setAvatarMode(humeVoice.isConnected ? "listening" : "idle");
}

async function toggleVoice() {
  if (humeVoice.isConnected) {
    humeVoice.disconnect();
    updateVoiceButton();
    return;
  }

  voiceButton.disabled = true;
  try {
    await humeVoice.connect(activeRole);
  } catch {
    addMessage(
      "system",
      "Hume voice is not connected yet. The text demo still works while you add credentials.",
    );
  } finally {
    voiceButton.disabled = false;
    updateVoiceButton();
  }
}

function updateVoiceButton() {
  voiceButton.classList.toggle("active", humeVoice.isConnected);
  voiceButton.querySelector("span:last-child")!.textContent = humeVoice.isConnected
    ? "End Voice"
    : "Start Hume Voice";
}

function submitUserText(text: string) {
  addMessage("user", text);
  const turnIndex = activeRoleUserTurns;
  activeRoleUserTurns += 1;

  if (humeVoice.sendText(text)) {
    setAvatarMode("thinking");
    return;
  }

  const reply = getDemoReply(text, turnIndex);
  window.setTimeout(() => {
    addMessage("assistant", reply);
    speakLocally(reply);
  }, 520);
  setAvatarMode("thinking");
}

function getDemoReply(input: string, turnIndex = 0) {
  const lowerInput = input.toLowerCase();

  if (activeRole.id === "dating") {
    if (turnIndex === 0) {
      const vibe = input.replace(/[.?!]+$/g, "").replace(/^act\s+/i, "").trim();
      return `Got it. I will act ${vibe || "that vibe"}. Start the scene: send me your first message like we just matched.`;
    }

    if (turnIndex === 1) {
      return "Feedback: your move was clear, which is good. To make it stronger, add one specific detail or playful observation so it feels less generic. Try a second version with a little more personality.";
    }

    return activeRole.demoReplies[2];
  }

  if (activeRole.id === "challenger" && /startup|idea|ship|business/.test(lowerInput)) {
    return activeRole.demoReplies[1];
  }

  if (activeRole.id === "selfHelp" && /calm|stuck|reset|anxious|stress/.test(lowerInput)) {
    return activeRole.demoReplies[1];
  }

  const index = Math.abs(hash(`${activeRole.id}:${input}`)) % activeRole.demoReplies.length;
  return activeRole.demoReplies[index];
}

function speakLocally(text: string) {
  if (!("speechSynthesis" in window)) {
    setAvatarMode("idle");
    return;
  }

  window.speechSynthesis.cancel();
  localVoiceUtterance = new SpeechSynthesisUtterance(text);
  localVoiceUtterance.rate = activeRole.id === "challenger" ? 1.03 : 0.95;
  localVoiceUtterance.pitch = activeRole.id === "dating" ? 1.08 : 0.96;
  localVoiceUtterance.volume = 0.9;
  localVoiceUtterance.onstart = () => setAvatarMode("speaking");
  localVoiceUtterance.onboundary = () => avatar.setEnergy(0.35 + Math.random() * 0.45);
  localVoiceUtterance.onend = () => {
    avatar.setEnergy(0.18);
    setAvatarMode("idle");
  };
  window.speechSynthesis.speak(localVoiceUtterance);
}

function addMessage(speaker: Speaker, text: string) {
  const trimmed = text.trim();
  if (!trimmed) return;

  const last = messages[messages.length - 1];
  if (last?.speaker === speaker && last.text === trimmed) return;

  messages.push({ id: messageId, speaker, label: speakerName(speaker), text: trimmed });
  messageId += 1;

  if (messages.length > 28) messages = messages.slice(-28);
  renderMessages();
}

function setAvatarMode(mode: AvatarMode) {
  avatar.setMode(mode);
  document.body.dataset.avatarMode = mode;
}

function setStatus(label: string, state: "idle" | "connecting" | "connected" | "error") {
  statusText.textContent = label;
  statusPill.dataset.state = state;
}

function speakerName(speaker: Speaker) {
  if (speaker === "user") return "You";
  if (speaker === "assistant") return activeRole.shortName;
  return "System";
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function hash(value: string) {
  let result = 0;
  for (let i = 0; i < value.length; i += 1) {
    result = (result << 5) - result + value.charCodeAt(i);
    result |= 0;
  }
  return result;
}
