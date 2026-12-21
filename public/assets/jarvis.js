import { createVoiceControls } from "./voice.js";

const elements = {
  form: document.querySelector("#chat-form"),
  input: document.querySelector("#chat-input"),
  log: document.querySelector("#chat-log"),
  status: document.querySelector("#jarvis-status"),
  send: document.querySelector("#send-button"),
  clear: document.querySelector("#clear-button"),
  cloud: document.querySelector("#cloud-opt-in"),
  cloudCopy: document.querySelector("#cloud-consent-copy"),
  mode: document.querySelector("#mode-label"),
  mic: document.querySelector("#mic-button"),
  read: document.querySelector("#read-button"),
  stop: document.querySelector("#stop-button")
};

const NO_MATCH = "I don't have a confirmed answer for that yet. Try asking about a public project, the reference architecture, or how to contact the founder.";
const SENSITIVE_PATTERNS = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?\d[\d\s().-]{7,}\d)\b/,
  /\b(?:\d[ -]*?){13,19}\b/,
  /\b\d{3}-\d{2}-\d{4}\b/
];
let knowledge;
let requestController;
let requestSequence = 0;
let busy = false;

const voice = createVoiceControls({
  input: elements.input,
  status: elements.status,
  onListeningChange(listening) {
    elements.mic.textContent = listening ? "Cancel listening" : "Use microphone";
    elements.mic.setAttribute("aria-pressed", String(listening));
  },
  onSpeakingChange(speaking) {
    elements.stop.disabled = !speaking;
  }
});

function setStatus(message, state = "ready") {
  elements.status.dataset.state = state;
  elements.status.textContent = message;
}

function normalise(text) {
  return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").trim();
}

function matchRecords(message) {
  const query = normalise(message);
  if (!query || !knowledge) return [];
  return knowledge.records
    .filter((record) =>
      (record.contentStatus === "published" && record.visible) ||
      (record.id === "nagarik-shield-pending" && record.contentStatus === "pending-owner-confirmation" && query.includes("nagarik"))
    )
    .map((record) => {
      const terms = [record.title, ...record.keywords].map(normalise);
      const score = terms.reduce((total, term) => {
        if (!term) return total;
        return total + (query.includes(term) ? Math.max(2, term.split(/\s+/).length) : 0);
      }, 0);
      return { record, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((entry) => entry.record);
}

function appendMessage(text, kind) {
  const paragraph = document.createElement("p");
  paragraph.className = kind === "user" ? "user-message" : "assistant-message";
  paragraph.textContent = text;
  elements.log.append(paragraph);
  return paragraph;
}

function appendSources(sourceIds) {
  if (!Array.isArray(sourceIds) || !knowledge) return;
  const allowed = new Map(knowledge.sources.map((source) => [source.id, source]));
  const sources = [...new Set(sourceIds)].map((id) => allowed.get(id)).filter(Boolean);
  if (!sources.length) return;
  const list = document.createElement("ul");
  list.className = "source-list";
  for (const source of sources) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = source.label;
    item.append(link);
    list.append(item);
  }
  elements.log.append(list);
}

function isSensitive(message) {
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(message));
}

function localAnswer(message) {
  const records = matchRecords(message);
  return {
    reply: records.length ? records.map((record) => record.summary).join("\n\n") : NO_MATCH,
    sourceIds: records.flatMap((record) => record.sourceIds)
  };
}

function setBusy(next) {
  busy = next;
  elements.send.disabled = next;
  elements.input.disabled = next;
  elements.send.setAttribute("aria-busy", String(next));
}

async function checkCloudStatus() {
  try {
    const response = await fetch("/api/status", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("status unavailable");
    const result = await response.json();
    elements.cloud.disabled = result.cloudChatEnabled !== true;
    if (!elements.cloud.disabled) {
      elements.mode.textContent = "Website guide · local";
    } else {
      elements.mode.textContent = "Website guide · local";
    }
  } catch {
    elements.cloud.disabled = true;
    elements.mode.textContent = "Website guide · local";
  }
}

async function submitMessage(event) {
  event.preventDefault();
  if (busy) return;
  const message = elements.input.value.trim();
  if (!message || message.length > 1000) {
    setStatus("Error · enter a question between 1 and 1,000 characters.", "error");
    return;
  }
  appendMessage(message, "user");
  elements.input.value = "";
  voice.cancelListening();
  voice.stopSpeaking();

  if (!elements.cloud.checked) {
    const result = localAnswer(message);
    const answer = appendMessage(result.reply, "assistant");
    voice.setReply(result.reply);
    appendSources(result.sourceIds);
    setStatus("Ready · Website guide · your typed question stayed in this browser.");
    answer.scrollIntoView({ block: "nearest" });
    return;
  }

  if (isSensitive(message)) {
    appendMessage("This message looks like it may contain sensitive information, so it was not sent. Please remove personal or confidential details and try a general question.", "assistant");
    setStatus("Blocked · sensitive-pattern check prevented a network request.", "error");
    return;
  }

  requestController?.abort();
  const controller = new AbortController();
  requestController = controller;
  const sequence = ++requestSequence;
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  setBusy(true);
  setStatus("Processing · only this message is sent to the configured provider.", "processing");
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ message }),
      signal: controller.signal
    });
    const payload = await response.json();
    if (sequence !== requestSequence || controller.signal.aborted) return;
    if (!response.ok) throw new Error(payload?.error?.message || "The guide could not complete that request.");
    const reply = typeof payload.reply === "string" ? payload.reply : NO_MATCH;
    appendMessage(reply, "assistant");
    voice.setReply(reply);
    appendSources(payload.sourceIds);
    setStatus("Ready · Cloud-assisted JARVIS replied. The frontend timeout does not confirm provider-side cancellation.");
  } catch (error) {
    if (sequence !== requestSequence) return;
    if (controller.signal.aborted) {
      setStatus("Offline · request timed out or was canceled. Provider-side cancellation is not confirmed.", "error");
    } else {
      appendMessage("Cloud chat is temporarily unavailable. The website guide remains available in local mode.", "assistant");
      setStatus("Error · cloud chat could not complete the request.", "error");
    }
  } finally {
    window.clearTimeout(timeout);
    if (sequence === requestSequence) {
      requestController = undefined;
      setBusy(false);
    }
  }
}

async function initialise() {
  try {
    const response = await fetch("/assets/knowledge.json", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("knowledge unavailable");
    knowledge = await response.json();
    setStatus("Ready · Website guide · your typed question stays in this browser.");
  } catch {
    setStatus("Offline · the public knowledge file could not be loaded. Contact the founder for help.", "error");
  }
  await checkCloudStatus();
}

elements.form.addEventListener("submit", submitMessage);
elements.clear.addEventListener("click", () => {
  requestSequence += 1;
  requestController?.abort();
  requestController = undefined;
  setBusy(false);
  elements.log.replaceChildren();
  elements.input.value = "";
  voice.setReply("");
  voice.cancelListening();
  voice.stopSpeaking();
  setStatus("Ready · conversation cleared from page memory.");
  elements.input.focus();
});
elements.cloud.addEventListener("change", () => {
  if (!elements.cloud.checked && requestController) {
    requestSequence += 1;
    requestController.abort();
    requestController = undefined;
    setBusy(false);
  }
  elements.cloudCopy.hidden = !elements.cloud.checked;
  elements.mode.textContent = elements.cloud.checked ? "Cloud-assisted · opt-in" : "Website guide · local";
  setStatus(elements.cloud.checked
    ? "Cloud-assisted selected · review the disclosure before sending."
    : "Ready · Website guide · your typed question stays in this browser.");
});
elements.mic.addEventListener("click", () => {
  if (elements.mic.getAttribute("aria-pressed") === "true") voice.cancelListening();
  else void voice.startListening();
});
elements.read.addEventListener("click", voice.readAloud);
elements.stop.addEventListener("click", voice.stopSpeaking);
document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => {
    elements.input.value = button.dataset.prompt || "";
    elements.input.focus();
  });
});
void initialise();
