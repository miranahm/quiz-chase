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

// Phones pause the sound after calls and when the page has been in the background
async function play(melody) {
  if (!on || !context) return;
  try {
    if (context.state !== "running") await context.resume();
    melody();
  } catch {
    // The phone does not allow sound right now
  }
}

export function correct() {
  play(() => {
    tone(660, 0, 0.15);
    tone(880, 0.12, 0.3);
  });
}

export function wrong() {
  play(() => {
    tone(330, 0, 0.2, "triangle", 0.35);
    tone(247, 0.18, 0.4, "triangle", 0.35);
  });
}

export function win() {
  play(() => {
    [523, 659, 784, 1047].forEach((frequency, i) => tone(frequency, i * 0.13, i === 3 ? 0.6 : 0.2));
  });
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
