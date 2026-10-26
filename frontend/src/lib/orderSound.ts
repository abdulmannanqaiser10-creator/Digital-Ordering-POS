const STORAGE_KEY = "4am-order-sound";

export function isOrderSoundEnabled() {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "0") return false;
    if (raw === "1") return true;
    const printer = window.localStorage.getItem("4am-printer-settings");
    if (printer) {
      const parsed = JSON.parse(printer) as { soundEnabled?: boolean };
      if (parsed.soundEnabled === false) return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function setOrderSoundEnabled(enabled: boolean) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
}

/** Short café chime via Web Audio — no external sound file. */
export async function playOrderChime(): Promise<"played" | "blocked" | "disabled"> {
  if (typeof window === "undefined") return "disabled";
  if (!isOrderSoundEnabled()) return "disabled";
  try {
    const Ctx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return "blocked";
    const ctx = new Ctx();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (ctx.state !== "running") {
      await ctx.close();
      return "blocked";
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: 0, dur: 0.12 },
      { freq: 659.25, start: 0.1, dur: 0.14 },
      { freq: 783.99, start: 0.22, dur: 0.22 },
    ];
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = note.freq;
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.08, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    }
    setTimeout(() => void ctx.close(), 700);
    return "played";
  } catch {
    return "blocked";
  }
}

export async function announceNewOrder(
  tableNumber: number | null
): Promise<"played" | "blocked" | "disabled"> {
  if (typeof window === "undefined" || !isOrderSoundEnabled()) return "disabled";

  const table = Number.isInteger(tableNumber) && Number(tableNumber) > 0
    ? ` Table No ${tableNumber}`
    : " Received";
  const message = `New Order${table}`;

  if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
    return playOrderChime();
  }

  try {
    return await new Promise<"played" | "blocked">((resolve) => {
      let settled = false;
      const utterance = new SpeechSynthesisUtterance(message);
      utterance.lang = "en-US";
      utterance.rate = 0.95;
      const timeout = setTimeout(() => {
        if (settled) return;
        window.speechSynthesis.cancel();
        void playOrderChime().then((result) => {
          settled = true;
          resolve(result === "played" ? "played" : "blocked");
        });
      }, 10_000);
      const finish = (result: "played" | "blocked") => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve(result);
      };
      utterance.onend = () => finish("played");
      utterance.onerror = () => {
        void playOrderChime().then((result) =>
          finish(result === "played" ? "played" : "blocked")
        );
      };
      window.speechSynthesis.speak(utterance);
    });
  } catch {
    return playOrderChime();
  }
}
