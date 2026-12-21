const lang = "en-IN";

export function createVoiceControls({ input, status, onListeningChange, onSpeakingChange }) {
  let recognition = null;
  let latestReply = "";

  function setStatus(message) {
    status.textContent = message;
  }

  function localRecognitionConstructor() {
    const candidate = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!candidate || typeof candidate.available !== "function") return null;
    return candidate;
  }

  async function startListening() {
    const Recognition = localRecognitionConstructor();
    if (!Recognition) {
      setStatus("Offline · on-device speech recognition is unavailable. You can type instead.");
      return;
    }
    try {
      const availability = await Recognition.available({ langs: [lang], processLocally: true });
      if (availability !== "available") {
        setStatus("Offline · the on-device language pack is unavailable. You can type instead.");
        return;
      }
      recognition = new Recognition();
      recognition.lang = lang;
      recognition.processLocally = true;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.onstart = () => {
        onListeningChange(true);
        setStatus("Listening · speak your question, then review the transcript.");
      };
      recognition.onresult = (event) => {
        let transcript = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          transcript += event.results[index][0].transcript;
        }
        input.value = transcript.trim();
        setStatus("Transcript review · edit the text before pressing Send.");
      };
      recognition.onerror = (event) => {
        onListeningChange(false);
        setStatus(event.error === "not-allowed"
          ? "Error · microphone permission was denied. You can type instead."
          : "Error · speech recognition stopped. You can type or try again.");
      };
      recognition.onend = () => {
        onListeningChange(false);
        recognition = null;
      };
      await recognition.start();
    } catch {
      recognition = null;
      onListeningChange(false);
      setStatus("Error · on-device recognition could not start. You can type instead.");
    }
  }

  function cancelListening() {
    if (recognition) {
      recognition.abort();
      recognition = null;
      onListeningChange(false);
      setStatus("Ready · recording canceled. Review the text before sending.");
    }
  }

  function setReply(text) {
    latestReply = text;
  }

  function readAloud() {
    if (!("speechSynthesis" in window)) {
      setStatus("Offline · speech playback is unavailable. Replies remain text-only.");
      return;
    }
    const localVoice = window.speechSynthesis.getVoices().find((voice) => voice.localService);
    if (!localVoice || !latestReply) {
      setStatus("Offline · no local speech voice is available. Replies remain text-only.");
      return;
    }
    stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(latestReply);
    utterance.voice = localVoice;
    utterance.onstart = () => {
      onSpeakingChange(true);
      setStatus("Speaking · playback uses an available local speech voice.");
    };
    utterance.onend = () => {
      onSpeakingChange(false);
      setStatus("Ready · speech playback finished.");
    };
    utterance.onerror = () => {
      onSpeakingChange(false);
      setStatus("Error · speech playback stopped. The reply remains available as text.");
    };
    window.speechSynthesis.speak(utterance);
  }

  function stopSpeaking() {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    onSpeakingChange(false);
    setStatus("Ready · speech playback stopped.");
  }

  return { startListening, cancelListening, setReply, readAloud, stopSpeaking };
}
