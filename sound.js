// Sounds are generated in the browser, so there are no audio files to load
let context = null;
let on = true;
try {
  on = localStorage.getItem("sound") !== "off";
} catch {
  // Storage is blocked, sound stays on
}

// Browsers only allow sound after the player has touched the page
function unlock() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  context ??= new AudioContext();
  if (context.state !== "running") context.resume().catch(() => {});
}
document.addEventListener("click", unlock, true);

function tone(frequency, start, length, type = "sine", volume = 0.2) {
  if (!on || context?.state !== "running") return;
  const from = context.currentTime + start;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, from);
  gain.gain.exponentialRampToValueAtTime(volume, from + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, from + length);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(from);
  oscillator.stop(from + length);
}

export function correct() {
  tone(660, 0, 0.15);
  tone(880, 0.12, 0.3);
}

export function wrong() {
  tone(220, 0, 0.2, "triangle", 0.3);
  tone(165, 0.18, 0.4, "triangle", 0.3);
}

export function win() {
  [523, 659, 784, 1047].forEach((frequency, i) => tone(frequency, i * 0.13, i === 3 ? 0.6 : 0.2));
}

export function isOn() {
  return on;
}

export function toggle() {
  on = !on;
  try {
    localStorage.setItem("sound", on ? "on" : "off");
  } catch {
    // The choice then only lasts until the page is closed
  }
  if (on) correct();
}
