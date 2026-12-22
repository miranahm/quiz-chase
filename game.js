// ---------- Settings ----------
const SQUARES = 12;
const SECONDS_PER_QUESTION = 20;
const PASS_STEPS = 2;
const COLORS = ["#2f6fb0", "#c2453d"];

// ---------- What this device knows ----------
let state = null;     // the whole game, shared between devices when playing online
let players = [];     // [{ name, figure, online }]
let mySeat = null;    // 0 or 1 online, null when both players share one device
let online = null;    // the online module, loaded only when needed
let mode = null;      // "local", "create" or "join"
let drawnFigures = "";

const roomId = new URLSearchParams(location.search).get("rum");
const byId = id => document.getElementById(id);
const now = () => (online ? online.serverNow() : Date.now());

// ---------- Rules ----------
function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function newGame(starter = 0, used = []) {
  return {
    version: 1,
    starter,
    turn: starter,
    answering: starter,   // differs from turn when a question is passed
    phase: "choose",      // "choose", "question", "result" or "over"
    positions: players.map((_, i) => (i * SQUARES) / players.length),
    lifelines: players.map(() => ({ fifty: true, swap: true, pass: true })),
    level: null,
    question: null,       // { text, correct, answers, removed, picked }
    deadline: null,
    retry: false,         // true when the same player gets a new question
    message: "",
    used                  // indexes of questions already asked
  };
}

function nextSeat(seat) {
  return (seat + 1) % players.length;
}

function askQuestion(s, level) {
  const onLevel = QUESTIONS.map((_, i) => i).filter(i => QUESTIONS[i].level === level);
  let unused = onLevel.filter(i => !s.used.includes(i));
  if (unused.length === 0) {
    // Every question on the level has been asked, start over
    s.used = s.used.filter(i => !onLevel.includes(i));
    unused = onLevel;
  }
  const index = shuffle(unused)[0];
  const picked = QUESTIONS[index];
  s.used.push(index);
  s.level = level;
  s.question = {
    text: picked.text,
    correct: picked.correct,
    answers: shuffle([picked.correct, ...picked.wrong]),
    removed: [],
    picked: null
  };
  s.answering = s.turn;
  s.phase = "question";
  s.retry = false;
  s.message = "";
  s.deadline = now() + SECONDS_PER_QUESTION * 1000;
}

function answer(s, picked) {
  const seat = s.answering;
  const passed = seat !== s.turn;
  const isCorrect = picked === s.question.correct;
  const reason = picked === null ? "Tiden är slut." : isCorrect ? "Rätt!" : "Fel.";
  s.question.picked = picked;
  s.phase = "result";

  if (isCorrect) {
    const steps = passed ? PASS_STEPS : s.level;
    const caught = move(s, seat, steps);
    if (caught === -1) {
      s.message = `${reason} ${players[seat].name} går ${steps} steg.`;
    } else {
      s.phase = "over";
      s.message = `${reason} ${players[seat].name} fångade ${players[caught].name}!`;
    }
  } else if (passed) {
    s.retry = true;
    s.message = `${reason} ${players[s.turn].name} får en ny fråga.`;
  } else {
    s.message = `${reason} ${players[seat].name} står kvar.`;
  }
}

// Returns the seat that was caught, or -1. Landing on or passing someone counts.
function move(s, seat, steps) {
  const caught = s.positions.findIndex((position, other) => {
    if (other === seat) return false;
    return (position - s.positions[seat] + SQUARES) % SQUARES <= steps;
  });
  s.positions[seat] = (s.positions[seat] + steps) % SQUARES;
  return caught;
}

function continueGame(s) {
  if (s.retry) {
    askQuestion(s, s.level);
    return;
  }
  s.turn = nextSeat(s.turn);
  s.answering = s.turn;
  s.phase = "choose";
  s.message = "";
}

function useLifeline(s, name) {
  s.lifelines[s.turn][name] = false;
  if (name === "fifty") {
    const wrong = s.question.answers.filter(a => a !== s.question.correct);
    s.question.removed = shuffle(wrong).slice(0, 2);
  } else if (name === "swap") {
    askQuestion(s, s.level);
  } else if (name === "pass") {
    s.answering = nextSeat(s.turn);
    s.deadline = now() + SECONDS_PER_QUESTION * 1000;
  }
}

// The player we are waiting for, or null when anyone may continue
function activeSeat() {
  if (state.phase === "choose") return state.turn;
  if (state.phase === "question") return state.answering;
  if (state.phase === "result") return state.retry ? state.turn : nextSeat(state.turn);
  return null;
}

function isMyMove() {
  const active = activeSeat();
  return mySeat === null || active === null || active === mySeat;
}

// Every change goes through here: copy the state, change the copy, save it
async function change(update) {
  const before = state;
  const after = structuredClone(before);
  update(after);
  after.version = before.version + 1;
  if (!online) {
    state = after;
    draw();
    return;
  }
  try {
    await online.saveState(before.version, after);
  } catch (error) {
    showError("Draget kunde inte sparas. Kontrollera nätet och försök igen.", error);
  }
}

// ---------- Drawing ----------
// Convert a square number to a point on the circle, square 0 at the top
function pointOnCircle(position, radius) {
  const angle = (position / SQUARES) * 2 * Math.PI - Math.PI / 2;
  return {
    x: 200 + radius * Math.cos(angle),
    y: 200 + radius * Math.sin(angle)
  };
}

function figureSvg(figure, color) {
  if (figure === "woman") {
    return `
      <path d="M-10 -14 Q-12 -32 0 -32 Q12 -32 10 -14 Z" fill="#5a3825"/>
      <circle cx="0" cy="-20" r="7.5" fill="#f0c9a4"/>
      <path d="M-4 -12 H4 L13 12 H-13 Z" fill="${color}"/>
      <path d="M-5 12 V22 M5 12 V22" stroke="#22303c" stroke-width="4"/>`;
  }
  return `
    <circle cx="0" cy="-20" r="8" fill="#f0c9a4"/>
    <path d="M-8.5 -20 Q-9 -31 0 -31 Q9 -31 8.5 -20 Q0 -27 -8.5 -20 Z" fill="#3a2a1e"/>
    <rect x="-10" y="-12" width="20" height="20" rx="4" fill="${color}"/>
    <path d="M-5 8 V22 M5 8 V22" stroke="#22303c" stroke-width="6"/>`;
}

function drawBoard() {
  // Rebuild only when the figures change, so that moves stay animated
  const figures = players.map(p => p.figure).join();
  if (figures === drawnFigures) return;
  drawnFigures = figures;

  let svg = "";
  for (let i = 0; i < SQUARES; i++) {
    const square = pointOnCircle(i, 150);
    const label = pointOnCircle(i, 102);
    svg += `<circle class="square" cx="${square.x}" cy="${square.y}" r="32"/>`;
    svg += `<text class="number" x="${label.x}" y="${label.y + 4}">${i + 1}</text>`;
  }
  players.forEach((player, i) => {
    svg += `<g class="player" id="player-${i}">${figureSvg(player.figure, COLORS[i])}</g>`;
  });
  byId("board").innerHTML = svg;
}

function draw() {
  showScreen("game");
  drawBoard();
  drawLegend();

  state.positions.forEach((position, i) => {
    const point = pointOnCircle(position, 150);
    // Shift the figures slightly when they share a square
    const shared = state.positions.some((p, other) => other !== i && p === position);
    const offset = shared ? (i === 0 ? -13 : 13) : 0;
    byId(`player-${i}`).style.transform =
      `translate(${point.x + offset}px, ${point.y + 4}px)`;
  });

  byId("status").textContent = statusText();
  drawQuestion();
  drawTimer();
  show("levels", state.phase === "choose" && isMyMove());
  show("next", state.phase === "result" && isMyMove());
  show("again", state.phase === "over");
  byId("message").textContent = state.message;
}

function drawLegend() {
  byId("legend").replaceChildren(...players.map((player, i) => {
    const item = document.createElement("span");
    const dot = document.createElement("i");
    dot.style.background = COLORS[i];
    item.append(dot, player.name + (i === mySeat ? " (du)" : ""));
    if (mySeat !== null && i !== mySeat && !player.online) {
      const note = document.createElement("small");
      note.textContent = " – inte ansluten";
      item.append(note);
    }
    return item;
  }));
}

function statusText() {
  const { phase, turn, answering } = state;
  const mine = mySeat !== null && isMyMove();
  const active = activeSeat();
  if (phase === "over") {
    return answering === mySeat ? "Du vann!" : `${players[answering].name} vann!`;
  }
  if (phase === "choose") {
    return mine ? "Din tur, välj svårighet" : `${players[turn].name} väljer svårighet`;
  }
  if (phase === "question") {
    if (answering !== turn) {
      return mine
        ? `${players[turn].name} lade över frågan till dig`
        : `${players[answering].name} svarar åt ${players[turn].name}`;
    }
    return mine ? "Du svarar" : `${players[answering].name} svarar`;
  }
  return mySeat === null || mine ? "" : `Väntar på ${players[active].name}`;
}

function drawTimer() {
  if (!state || state.phase !== "question") {
    byId("timer").textContent = "";
    return;
  }
  const seconds = Math.ceil((state.deadline - now()) / 1000);
  byId("timer").textContent =
    `${Math.min(SECONDS_PER_QUESTION, Math.max(0, seconds))} sekunder kvar`;
}

function drawQuestion() {
  const { question, phase, answering, turn } = state;
  show("question", phase !== "choose");
  if (phase === "choose") return;

  byId("question-text").textContent = question.text;
  byId("answers").classList.toggle("watching", phase === "question" && !isMyMove());
  byId("answers").replaceChildren(...question.answers.map(text => {
    const removed = question.removed.includes(text);
    const button = document.createElement("button");
    button.textContent = text;
    button.disabled = phase !== "question" || removed || !isMyMove();
    button.classList.toggle("removed", removed);
    button.classList.toggle("correct", phase !== "question" && text === question.correct);
    button.classList.toggle("wrong", text !== question.correct && text === question.picked);
    button.addEventListener("click", () => change(s => answer(s, text)));
    return button;
  }));

  show("lifelines", phase === "question" && answering === turn && isMyMove());
  document.querySelectorAll("[data-lifeline]").forEach(button => {
    button.disabled = !state.lifelines[turn][button.dataset.lifeline];
  });
}

function show(id, visible) {
  byId(id).hidden = !visible;
}

function showScreen(name) {
  ["home", "start", "lobby", "game"].forEach(id => show(id, id === name));
}

function showError(text, error) {
  if (error) console.error(error);
  byId("error").textContent = text;
}

// ---------- Timer ----------
let handledVersion = null;
setInterval(() => {
  if (!state || state.phase !== "question") return;
  drawTimer();
  // The other device steps in if the answering player has lost the connection
  const grace = isMyMove() ? 0 : 3000;
  if (now() >= state.deadline + grace && handledVersion !== state.version) {
    handledVersion = state.version;
    change(s => answer(s, null));
  }
}, 250);

// ---------- Start ----------
function showForm(newMode) {
  mode = newMode;
  const local = mode === "local";
  show("player-1-fields", local);
  byId("player-1-fields").disabled = !local;
  byId("player-0-legend").textContent = local ? "Spelare 1" : "Du";
  byId("submit").textContent =
    { local: "Starta spelet", create: "Skapa spel", join: "Gå med" }[mode];
  showScreen("start");
}

function readPlayer(i) {
  return {
    name: byId(`name-${i}`).value.trim() || `Spelare ${i + 1}`,
    figure: document.querySelector(`[name="figure-${i}"]:checked`).value
  };
}

async function connect() {
  if (!online) {
    const module = await import("./online.js");
    await module.signIn();
    online = module;
  }
}

function openRoom(id, seat) {
  mySeat = seat;
  history.replaceState(null, "", `?rum=${id}`);
  online.watchRoom(id, seat, {
    onPlayers(list) {
      players = list;
      if (players.length < 2) {
        byId("link").value = location.href;
        showScreen("lobby");
      } else if (state) {
        draw();
      } else {
        online.startGame(newGame()).catch(error => showError("Spelet kunde inte startas.", error));
      }
    },
    onState(newState) {
      state = newState;
      if (state && players.length === 2) draw();
    },
    onError(error) {
      showError("Kontakten med spelet bröts. Ladda om sidan.", error);
    }
  });
}

byId("start").addEventListener("submit", async event => {
  event.preventDefault();
  showError("");
  if (mode === "local") {
    players = [readPlayer(0), readPlayer(1)];
    state = newGame();
    draw();
    return;
  }
  byId("submit").disabled = true;
  try {
    await connect();
    if (mode === "create") {
      openRoom(await online.createRoom(readPlayer(0)), 0);
    } else {
      await online.joinRoom(roomId, readPlayer(0));
      openRoom(roomId, 1);
    }
  } catch (error) {
    showError("Det gick inte att ansluta. Kontrollera nätet och försök igen.", error);
  }
  byId("submit").disabled = false;
});

byId("choose-online").addEventListener("click", () => showForm("create"));
byId("choose-local").addEventListener("click", () => showForm("local"));

document.querySelectorAll("[data-level]").forEach(button => {
  button.addEventListener("click", () =>
    change(s => askQuestion(s, Number(button.dataset.level))));
});
document.querySelectorAll("[data-lifeline]").forEach(button => {
  button.addEventListener("click", () =>
    change(s => useLifeline(s, button.dataset.lifeline)));
});
byId("next").addEventListener("click", () => change(continueGame));
byId("again").addEventListener("click", () =>
  change(s => Object.assign(s, newGame(nextSeat(s.starter), s.used))));
byId("leave").addEventListener("click", () => {
  if (state.phase === "over" || confirm("Vill du lämna spelet?")) {
    location.href = location.pathname;
  }
});

byId("share").addEventListener("click", async () => {
  const url = byId("link").value;
  try {
    if (navigator.share) {
      await navigator.share({ title: "Quiz Chase", text: "Spela Quiz Chase med mig!", url });
    } else {
      await navigator.clipboard.writeText(url);
      byId("share-status").textContent = "Länken är kopierad.";
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      byId("link").select();
      byId("share-status").textContent = "Kopiera länken i rutan.";
    }
  }
});

async function openLink() {
  byId("status").textContent = "";
  try {
    await connect();
    const seat = await online.findSeat(roomId);
    if (seat === "missing") {
      showError("Spelet finns inte. Be om en ny länk eller skapa ett eget.");
      showScreen("home");
    } else if (seat === "full") {
      showError("Det är redan två spelare i det här spelet.");
      showScreen("home");
    } else if (seat === "free") {
      showForm("join");
    } else {
      openRoom(roomId, seat);
    }
  } catch (error) {
    showError("Det gick inte att ansluta. Kontrollera nätet och ladda om sidan.", error);
    showScreen("home");
  }
}

if (roomId) {
  openLink();
} else {
  showScreen("home");
}
