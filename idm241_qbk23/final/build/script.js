// Final Build: a Home feed of image cards. Each card has a Board button, a Save button
// and a pushpin. One board picker window (board rows + Create board) and one Saved
// message are shared: the picker opens under whichever Board button was clicked.
// Only the cursor changes instantly. CSS transitions every other change; this script
// switches classes, and keeps the "database" in the browser's localStorage.

const NORMAL = 150; // ms, matches --normal in style.css
const TOAST_MS = 4000; // the Saved message stays for 4 seconds

const picker = document.querySelector(".picker");
const search = document.querySelector(".picker-search");
const list = document.querySelector(".picker-list");
const allLabel = document.querySelector(".all-label");
const noResults = document.querySelector(".no-results");
const createRow = document.querySelector(".create");
const createForm = document.querySelector(".create-form");
const createInput = document.querySelector(".create-input");
const createBtn = document.querySelector(".create-btn");
const createCancel = document.querySelector(".create-cancel");
const toast = document.querySelector(".toast");
const toastContent = document.querySelector(".toast-content");
const toastThumb = document.querySelector(".toast-thumb");
const toastBoard = document.querySelector(".toast-board");
const toastUndo = document.querySelector(".toast-undo");
const toastBar = document.querySelector(".toast-bar");

// ===== Masonry Home feed =====
// Cards are placed into real column containers (shortest column first), then each
// column's photos are cropped slightly taller (object-fit: cover) so every column
// ends at the same line. Columns: 4 on wide screens, 3 on medium, 2 on phones.
const feed = document.querySelector(".feed");
const feedCards = [...feed.querySelectorAll(".stage")];
let feedColumns = 0;

function columnCount() {
  const w = window.innerWidth;
  return w > 1000 ? 4 : w > 640 ? 3 : 2;
}

function layoutFeed() {
  const n = columnCount();
  if (n !== feedColumns) {
    feedColumns = n;
    const cols = Array.from({ length: n }, () => {
      const col = document.createElement("div");
      col.className = "feed-col";
      return col;
    });
    const heights = new Array(n).fill(0);
    feedCards.forEach((stage) => {
      const i = heights.indexOf(Math.min(...heights));
      cols[i].appendChild(stage);
      heights[i] += parseFloat(stage.dataset.ratio) + 0.06;
    });
    feed.replaceChildren(...cols);
    feed.classList.add("is-masonry");
  }
  // Flush bottoms: share each column's leftover height among its photos
  const cols = [...feed.querySelectorAll(".feed-col")];
  const width = cols[0].clientWidth;
  const gap = parseFloat(getComputedStyle(cols[0]).rowGap) || 0;
  const base = cols.map((col) => {
    const stages = [...col.children];
    return stages.reduce((sum, st) => sum + parseFloat(st.dataset.ratio) * width, 0) + gap * Math.max(0, stages.length - 1);
  });
  const target = Math.max(...base);
  cols.forEach((col, i) => {
    const stages = [...col.children];
    const extra = stages.length ? (target - base[i]) / stages.length : 0;
    stages.forEach((st) => {
      st.querySelector(".card img").style.height = Math.round(parseFloat(st.dataset.ratio) * width + extra) + "px";
    });
  });
}

layoutFeed();
let layoutQueued = false;
window.addEventListener("resize", () => {
  if (layoutQueued) return;
  layoutQueued = true;
  requestAnimationFrame(() => {
    layoutQueued = false;
    layoutFeed();
  });
});

// One object per image card in the feed
const cards = [...document.querySelectorAll(".stage")].map((el) => ({
  el,
  id: el.dataset.card,
  boardBtn: el.querySelector(".board-btn"),
  boardName: el.querySelector(".board-name"),
  saveBtn: el.querySelector(".save-btn"),
  pin: el.querySelector(".pin"),
  wasSaved: null,
}));

// ===== "Database" (localStorage) =====
const KEY = "idm241-final-feed";
const DEFAULT_STATE = { lastBoard: "Beach", newBoards: [], saved: {} };

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY)) || {};
    return {
      lastBoard: stored.lastBoard || DEFAULT_STATE.lastBoard,
      newBoards: Array.isArray(stored.newBoards) ? stored.newBoards : [],
      saved: stored.saved && typeof stored.saved === "object" ? stored.saved : {},
    };
  } catch (error) {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

function saveState() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (error) {
    // Private windows can block storage; the page still works for this visit
  }
}

let state = loadState();

function savedTo(card) {
  return state.saved[card.id] || null;
}

// ===== Board rows =====
function allRows() {
  return [...list.querySelectorAll(".row")];
}

function findBoard(name) {
  const row = allRows().find((r) => r.dataset.board.toLowerCase() === name.toLowerCase());
  return row ? row.dataset.board : null;
}

function addBoardRow(name, grow) {
  const row = document.createElement("div");
  row.className = "row";
  row.dataset.board = name;
  row.innerHTML =
    '<span class="row-thumb" aria-hidden="true"></span>' +
    '<span class="row-name"></span>' +
    '<button type="button" class="row-save">Save</button>';
  row.querySelector(".row-thumb").textContent = name.charAt(0).toUpperCase();
  row.querySelector(".row-name").textContent = name;
  row.querySelector(".row-save").setAttribute("aria-label", "Save to " + name);
  row.addEventListener("click", onRowClick);

  if (grow) {
    // Start at height 0 and opacity 0%, then grow in over 0.2 seconds
    row.classList.add("is-new", "is-growing");
    allLabel.after(row);
    row.getBoundingClientRect();
    row.classList.remove("is-new");
    setTimeout(() => row.classList.remove("is-growing"), 250);
  } else {
    allLabel.after(row);
  }
}

// ===== Board name: fade out, resize the button, fade the new name in =====
function setBoardName(card, name, animate) {
  const { boardBtn, boardName } = card;
  if (boardName.textContent === name) return;

  if (!animate) {
    boardName.textContent = name;
    return;
  }

  boardName.classList.add("is-fading");          // old name: opacity 100% -> 0%
  setTimeout(() => {
    const startWidth = boardBtn.offsetWidth;
    boardName.textContent = name;
    boardBtn.style.width = "auto";
    const endWidth = boardBtn.offsetWidth;
    boardBtn.style.width = startWidth + "px";
    boardBtn.getBoundingClientRect();
    boardBtn.style.width = endWidth + "px";      // width grows/shrinks over 0.15s
    boardName.classList.remove("is-fading");     // new name: opacity 0% -> 100%
    setTimeout(() => (boardBtn.style.width = ""), NORMAL + 30);
  }, NORMAL);
}

// ===== Pushpin =====
// The Save button shrinks away (CSS, 0.1s) while the pushpin springs into the corner.
function pinIn(card, animate) {
  const { pin } = card;
  pin.classList.remove("is-popping");
  pin.classList.add("is-in");
  if (!animate) return;
  pin.classList.remove("is-dropping");
  pin.getBoundingClientRect();                   // restart the animation
  pin.classList.add("is-dropping");              // 0.5s spring into the corner
}

// The pushpin fades to gray and slides off (0.4s); the Save button grows back (CSS).
function pinOut(card, animate) {
  const { pin } = card;
  pin.classList.remove("is-in", "is-dropping");
  if (!animate) return;
  pin.getBoundingClientRect();
  pin.classList.add("is-popping");
}

// ===== Show one card's current state =====
function render(card, animate) {
  const board = savedTo(card);
  const saved = board !== null;
  if (saved !== card.wasSaved) {
    saved ? pinIn(card, animate && card.wasSaved !== null) : pinOut(card, animate && card.wasSaved !== null);
    card.wasSaved = saved;
  }
  card.el.classList.toggle("is-saved", saved);   // Save button hides, arrow fades, underline
  setBoardName(card, saved ? board : state.lastBoard, animate);
  card.saveBtn.tabIndex = saved ? -1 : 0;
  card.pin.setAttribute("aria-label", saved ? "Remove save from " + board : "Not saved");
  card.pin.tabIndex = saved ? 0 : -1;
}

function renderAll(animate) {
  cards.forEach((card) => render(card, animate));
}

// ===== Saving =====
let toastCard = null;                            // the card the Saved message is about

function saveTo(card, board) {
  state.saved[card.id] = board;                  // hidden: image card added to the board
  state.lastBoard = board;                       // hidden: default board for the next save
  saveState();                                   // hidden: database updated
  renderAll(true);                               // unsaved cards now show the new default board
  showToast(card, board);
}

function unsave(card) {
  delete state.saved[card.id];                   // hidden: image card removed from the board
  saveState();                                   // hidden: database updated
  render(card, true);
  if (toastCard === card) hideToast();
}

// ===== Saved message =====
let hideTimer = null;
let refillTimer = null;
let remaining = TOAST_MS;
let startedAt = 0;
let paused = false;

function setToastBoard(board) {
  toastBoard.textContent = board;
  const row = allRows().find((r) => r.dataset.board === board);
  const img = row && row.querySelector("img");
  toastThumb.style.backgroundImage = img ? "url('" + img.getAttribute("src") + "')" : "none";
  toastThumb.textContent = img ? "" : board.charAt(0).toUpperCase();
}

function setBar(widthPercent, ms, easing) {
  toastBar.style.transition = ms ? "width " + ms + "ms " + easing : "none";
  toastBar.style.width = widthPercent;
}

// Timer bar shrinks from where it is now to 0 over `ms`; then the message leaves
function countDown(ms) {
  remaining = ms;
  startedAt = performance.now();
  setBar("0%", ms, "linear");
  clearTimeout(hideTimer);
  if (!paused) hideTimer = setTimeout(hideToast, ms);
}

function showToast(card, board) {
  clearTimeout(refillTimer);
  toastCard = card;
  if (!toast.classList.contains("is-shown")) {
    paused = toast.matches(":hover");
    setToastBoard(board);
    setBar("100%", 0);
    toastBar.getBoundingClientRect();
    toast.classList.add("is-shown");             // slides up 16px, fades in (0.2s)
    countDown(TOAST_MS);
    return;
  }
  // Already showing: cross-fade to the new board and refill the timer bar
  clearTimeout(hideTimer);
  toastContent.classList.add("is-fading");
  setBar("100%", NORMAL, "ease");
  refillTimer = setTimeout(() => {
    setToastBoard(board);
    toastContent.classList.remove("is-fading");
    countDown(TOAST_MS);
  }, NORMAL);
}

function hideToast() {
  clearTimeout(hideTimer);
  clearTimeout(refillTimer);
  paused = false;
  toastCard = null;
  toast.classList.remove("is-shown");            // slides down 16px, fades out (0.15s)
}

// Hover ON / keyboard focus: the timer pauses where it is
function pauseToast() {
  if (paused || !toast.classList.contains("is-shown")) return;
  paused = true;
  clearTimeout(hideTimer);
  const done = performance.now() - startedAt;
  remaining = Math.max(0, remaining - done);
  setBar(getComputedStyle(toastBar).width, 0);
}

// Hover OFF: the timer keeps shrinking from where it stopped
function resumeToast() {
  if (!paused) return;
  paused = false;
  if (toast.classList.contains("is-shown")) countDown(remaining);
}

// ===== Board picker window (shared; moves to the card that opened it) =====
let pickerCard = null;

function isOpen() {
  return pickerCard !== null && pickerCard.el.classList.contains("is-open");
}

// Keep the window on screen: align it to the card's left edge, or shift it left
function placePicker(card) {
  picker.style.left = "0px";
  const cardBox = card.el.getBoundingClientRect();
  const width = picker.offsetWidth;
  const maxRight = document.documentElement.clientWidth - 16;
  const overflow = cardBox.left + width - maxRight;
  if (overflow > 0) picker.style.left = -Math.min(overflow, cardBox.left - 16) + "px";
}

function openPicker(card) {
  if (pickerCard && pickerCard !== card) {
    closePicker();
    resetPicker(true);
  }
  if (picker.parentElement !== card.el) {
    picker.classList.add("no-anim");
    card.el.appendChild(picker);
    picker.getBoundingClientRect();
    picker.classList.remove("no-anim");
  }
  pickerCard = card;
  placePicker(card);
  card.el.classList.add("is-open");
  card.boardBtn.setAttribute("aria-expanded", "true");
  setTimeout(() => search.focus({ preventScroll: true }), 50);
}

function closePicker() {
  if (!isOpen()) return;
  pickerCard.el.classList.remove("is-open");
  pickerCard.boardBtn.setAttribute("aria-expanded", "false");
  if (picker.contains(document.activeElement)) document.activeElement.blur();
  // Once it has finished sliding up (out of view), reset it for next time
  setTimeout(() => resetPicker(false), NORMAL + 30);
}

function resetPicker(force) {
  if (!force && isOpen()) return;
  picker.classList.add("no-anim");
  search.value = "";
  filterRows("");
  cards.forEach((card) => card.el.classList.remove("is-creating"));
  createInput.value = "";
  updateCreateBtn();
  list.scrollTop = 0;
  picker.getBoundingClientRect();
  picker.classList.remove("no-anim");
}

// SEARCH MODE: board rows whose names don't match fade out and collapse
function filterRows(text) {
  const query = text.trim().toLowerCase();
  let shown = 0;
  allRows().forEach((row) => {
    // While searching, the "Top choices" copies collapse so each board is listed once
    const isTop = row.classList.contains("top-row");
    const match = row.dataset.board.toLowerCase().includes(query) && !(isTop && query !== "");
    row.classList.toggle("is-collapsed", !match);
    if (match) shown++;
  });
  noResults.classList.toggle("is-shown", shown === 0);
  document.querySelectorAll(".picker-label").forEach((label) => {
    label.classList.toggle("is-collapsed", query !== "");
  });
}

// ===== Create board =====
function openCreateForm() {
  if (!pickerCard) return;
  pickerCard.el.classList.add("is-creating");    // row fades out, form fades in (0.1s)
  updateCreateBtn();
  setTimeout(() => createInput.focus({ preventScroll: true }), 50);
}

// Cancel: the form fades out while the "Create board" row fades back in (0.1s)
function cancelCreateForm() {
  if (!pickerCard) return;
  pickerCard.el.classList.remove("is-creating");
  createInput.value = "";
  updateCreateBtn();
  createRow.focus({ preventScroll: true });
}

function updateCreateBtn() {
  createBtn.disabled = createInput.value.trim() === "";
}

function createBoard() {
  const name = createInput.value.trim();
  if (!name || !pickerCard) return;
  const card = pickerCard;
  const existing = findBoard(name);
  const board = existing || name;
  if (!existing) {
    addBoardRow(board, true);
    state.newBoards.push(board);                 // hidden: new board added to the database
  }
  closePicker();
  saveTo(card, board);
}

// ===== Triggers =====
function onRowClick(event) {
  event.stopPropagation();
  if (!pickerCard) return;
  const card = pickerCard;
  closePicker();
  saveTo(card, event.currentTarget.dataset.board);
}

cards.forEach((card) => {
  // Board button: Click ON opens the picker under it, clicking it again closes it
  card.boardBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    isOpen() && pickerCard === card ? closePicker() : openPicker(card);
  });

  // Save button: Click ON saves to the board shown (it is hidden while saved)
  card.saveBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    closePicker();
    savedTo(card) === null ? saveTo(card, card.boardName.textContent) : unsave(card);
  });

  // Pushpin: Click ON removes the save
  card.pin.addEventListener("click", (event) => {
    event.stopPropagation();
    closePicker();
    if (savedTo(card) !== null) unsave(card);
  });

  card.pin.addEventListener("animationend", (event) => {
    if (event.target !== card.pin) return;
    card.pin.classList.remove("is-dropping", "is-popping");
  });
});

allRows().forEach((row) => row.addEventListener("click", onRowClick));

createRow.addEventListener("click", (event) => {
  event.stopPropagation();
  openCreateForm();
});

createRow.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    openCreateForm();
  }
});

createInput.addEventListener("input", updateCreateBtn);
createForm.addEventListener("submit", (event) => {
  event.preventDefault();
  createBoard();
});

search.addEventListener("input", () => filterRows(search.value));

toast.addEventListener("mouseenter", pauseToast);
toast.addEventListener("mouseleave", resumeToast);
toast.addEventListener("focusin", pauseToast);
toast.addEventListener("focusout", resumeToast);
toastUndo.addEventListener("click", (event) => {
  event.stopPropagation();
  if (toastCard) unsave(toastCard);
});
picker.addEventListener("click", (event) => event.stopPropagation());

createCancel.addEventListener("click", (event) => {
  event.stopPropagation();
  cancelCreateForm();
});

// KEYBOARD: Up / Down arrow keys move through the board list
function focusableInPicker() {
  const rows = allRows()
    .filter((r) => !r.classList.contains("is-collapsed"))
    .map((r) => r.querySelector(".row-save"));
  return [search, ...rows, createRow];
}

picker.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (pickerCard && pickerCard.el.classList.contains("is-creating")) return;
  const items = focusableInPicker();
  const i = items.indexOf(document.activeElement);
  if (i === -1) return;
  event.preventDefault();
  const next = event.key === "ArrowDown" ? Math.min(i + 1, items.length - 1) : Math.max(i - 1, 0);
  items[next].focus();
  items[next].scrollIntoView({ block: "nearest" });
});

// Click OFF: click outside the board picker window, or press Esc
// (Esc while naming a new board cancels the form instead)
document.addEventListener("click", closePicker);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (pickerCard && pickerCard.el.classList.contains("is-creating") && picker.contains(document.activeElement)) {
    cancelCreateForm();
    return;
  }
  closePicker();
});
window.addEventListener("resize", () => {
  if (isOpen()) placePicker(pickerCard);
});

// ===== Page load: the page starts out showing what the database holds =====
cards.forEach((card) => card.el.classList.add("no-anim"));
state.newBoards.forEach((board) => {
  if (!findBoard(board)) addBoardRow(board, false);
});
renderAll(false);
requestAnimationFrame(() => requestAnimationFrame(() => {
  cards.forEach((card) => card.el.classList.remove("no-anim"));
}));
