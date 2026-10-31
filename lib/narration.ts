"use client";

// Tour narration: speaks a line sentence by sentence with the browser's built-in voice (free, works
// offline on a Mac) and reports each sentence for subtitles. With the voice off, sentences advance on
// a reading-speed timer, so subtitles and timing still work.

// Speech belongs to the page that started it. Browsers keep talking after a refresh or when the tab
// is closed unless told otherwise, and a hot reload during development can orphan a narrator: stop
// anything left over when this module loads, and whenever the page goes away.
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  speechSynthesis.cancel();
  const silence = () => speechSynthesis.cancel();
  window.addEventListener("pagehide", silence);
  window.addEventListener("beforeunload", silence);
}

export function silenceAll() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel();
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z0-9“"‘'(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Roughly how long a sentence takes to say at a relaxed pace.
export function speechSeconds(text: string) {
  const words = text.split(/\s+/).filter(Boolean).length;
  return words / 2.6 + 0.45;
}

export function lineSeconds(text: string) {
  return splitSentences(text).reduce((s, x) => s + speechSeconds(x), 0);
}

// The most natural English voice available: Singapore English if installed, then the higher-quality
// system voices, then Google's, then anything English.
function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === "undefined") return null;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("en"));
  if (!voices.length) return null;
  const score = (v: SpeechSynthesisVoice) => {
    const n = v.name.toLowerCase();
    const l = v.lang.toLowerCase();
    let s = 0;
    if (l === "en-sg") s += 50;
    if (/premium|enhanced|natural|neural/.test(n)) s += 30;
    if (/siri/.test(n)) s += 25;
    if (n.includes("google uk english female")) s += 20;
    if (/samantha|daniel|karen|serena|moira|tessa/.test(n)) s += 12;
    if (l === "en-gb" || l === "en-au") s += 6;
    if (l === "en-us") s += 4;
    if (v.localService) s += 2;
    return s;
  };
  return [...voices].sort((a, b) => score(b) - score(a))[0];
}

export class Narrator {
  private sentences: string[] = [];
  private index = 0;
  private token = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private utter: SpeechSynthesisUtterance | null = null; // kept so the browser doesn't drop its callbacks
  private paused = false;
  private voice: SpeechSynthesisVoice | null = null;
  busy = false;
  stop_ = -1; // which tour stop is being narrated
  rate = 1; // speaking speed (follows the tour speed)

  constructor(
    public voiceOn: boolean,
    private onSentence: (s: string | null) => void,
  ) {
    if (typeof speechSynthesis !== "undefined") {
      this.voice = pickVoice();
      speechSynthesis.addEventListener?.("voiceschanged", () => (this.voice = pickVoice()));
    }
  }

  static get canSpeak() {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  say(text: string, stop: number) {
    this.halt();
    this.sentences = splitSentences(text);
    this.index = 0;
    this.stop_ = stop;
    this.busy = this.sentences.length > 0;
    this.paused = false;
    this.next(++this.token);
  }

  private next(tok: number) {
    if (tok !== this.token) return;
    if (this.index >= this.sentences.length) {
      this.busy = false;
      this.onSentence(null);
      return;
    }
    const s = this.sentences[this.index];
    this.onSentence(s);
    const advance = () => {
      if (tok !== this.token) return;
      this.index++;
      this.next(tok);
    };
    if (this.voiceOn && Narrator.canSpeak) {
      const u = new SpeechSynthesisUtterance(s);
      if (this.voice) u.voice = this.voice;
      u.lang = this.voice?.lang ?? "en-GB";
      u.rate = this.rate;
      let finished = false;
      // A cancelled sentence still reports "interrupted" a moment later: by then a newer sentence owns
      // this.timer, so only ever clear our own.
      let watchdog: ReturnType<typeof setTimeout> | null = null;
      const once = () => {
        if (finished) return;
        finished = true;
        if (watchdog) clearTimeout(watchdog);
        advance();
      };
      u.onend = once;
      u.onerror = once;
      this.utter = u;
      speechSynthesis.speak(u);
      // Some browsers occasionally never report the end of speech: never let the tour wait forever.
      watchdog = setTimeout(once, (speechSeconds(s) / this.rate) * 2000 + 2500);
      this.timer = watchdog;
    } else {
      this.timer = setTimeout(advance, (speechSeconds(s) / this.rate) * 1000);
    }
  }

  private halt() {
    this.token++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (Narrator.canSpeak) speechSynthesis.cancel();
    this.utter = null;
  }

  stop() {
    this.halt();
    this.busy = false;
    this.paused = false;
    this.stop_ = -1;
    this.onSentence(null);
  }

  pause() {
    if (!this.busy || this.paused) return;
    this.paused = true;
    // Simplest reliable pause across browsers: stop the current sentence and say it again on resume.
    this.halt();
  }

  resume() {
    if (!this.busy || !this.paused) return;
    this.paused = false;
    this.next(++this.token);
  }

  setVoice(on: boolean) {
    if (on === this.voiceOn) return;
    this.voiceOn = on;
    if (this.busy && !this.paused) {
      // Restart the current sentence in the new mode.
      this.halt();
      this.next(++this.token);
    }
  }
}
