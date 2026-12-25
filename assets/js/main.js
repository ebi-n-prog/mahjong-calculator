const TILE_GROUPS = {
  m: ["1m","2m","3m","4m","5m","5mr","6m","7m","8m","9m"],
  p: ["1p","2p","3p","4p","5p","5pr","6p","7p","8p","9p"],
  s: ["1s","2s","3s","4s","5s","5sr","6s","7s","8s","9s"],
  z: ["1z","2z","3z","4z","5z","6z","7z"]
};
const TILE_NAMES = {
  "1m":"1萬","2m":"2萬","3m":"3萬","4m":"4萬","5m":"5萬","5mr":"赤5萬","6m":"6萬","7m":"7萬","8m":"8萬","9m":"9萬",
  "1p":"1筒","2p":"2筒","3p":"3筒","4p":"4筒","5p":"5筒","5pr":"赤5筒","6p":"6筒","7p":"7筒","8p":"8筒","9p":"9筒",
  "1s":"1索","2s":"2索","3s":"3索","4s":"4索","5s":"5索","5sr":"赤5索","6s":"6索","7s":"7索","8s":"8索","9s":"9索",
  "1z":"東","2z":"南","3z":"西","4z":"北","5z":"白","6z":"發","7z":"中"
};
const WIND_NAMES = {"1z":"東","2z":"南","3z":"西","4z":"北"};
const MELD_META = {
  chi: {label:"チー", size:3, open:true},
  pon: {label:"ポン", size:3, open:true},
  daiminkan: {label:"大明槓", size:4, open:true},
  ankan: {label:"暗槓", size:4, open:false},
  kakan: {label:"加槓", size:1, open:true}
};
const CONDITION_LABELS = [
  ["riichi", "リーチ"],
  ["double-riichi", "ダブルリーチ"],
  ["ippatsu", "一発"],
  ["rinshan", "嶺上開花"],
  ["chankan", "槍槓"],
  ["haitei", "海底摸月"],
  ["houtei", "河底撈魚"]
];
const TILE_LIMIT = 4;
const MAX_HISTORY = 50;
const MOUSE_DRAG_THRESHOLD = 6;
const TOUCH_CANCEL_THRESHOLD = 10;
const TOUCH_LONG_PRESS_MS = 180;

let hand = [];
let melds = [];
let doraIndicators = [];
let uraDoraIndicators = [];
let inputMode = "hand";
let activeSuit = "m";
let draft = null;
let winIndex = null;
let pythonReady = false;
let suppressNextHandClick = false;
let dragState = null;
let historyPast = [];
let historyFuture = [];
let lastResultText = "";

const handArea = document.querySelector("#hand-area");
const palette = document.querySelector("#tile-palette");
const countLabel = document.querySelector("#hand-count");
const progressBar = document.querySelector("#hand-progress-bar");
const undoButton = document.querySelector("#undo-btn");
const redoButton = document.querySelector("#redo-btn");
const validationMessage = document.querySelector("#validation-message");
const meldEditor = document.querySelector("#meld-editor");
const meldDraftArea = document.querySelector("#meld-draft");
const confirmModal = document.querySelector("#confirm-modal");

function imagePath(code) { return `./assets/tiles/${code}.svg`; }
function normalizedCode(code) { return code.endsWith("r") ? code.slice(0, 2) : code; }

function createSnapshot() {
  return {
    hand: [...hand],
    melds: melds.map(m => ({ type: m.type, opened: m.opened, tiles: [...m.tiles] })),
    doraIndicators: [...doraIndicators],
    uraDoraIndicators: [...uraDoraIndicators],
    winIndex
  };
}
function applySnapshot(snapshot) {
  hand = [...snapshot.hand];
  melds = snapshot.melds.map(m => ({ type: m.type, opened: m.opened, tiles: [...m.tiles] }));
  doraIndicators = [...snapshot.doraIndicators];
  uraDoraIndicators = [...snapshot.uraDoraIndicators];
  winIndex = snapshot.winIndex;
  draft = null;
  render();
}
function pushHistory() {
  historyPast.push(createSnapshot());
  if (historyPast.length > MAX_HISTORY) historyPast.shift();
  historyFuture = [];
}
function undoHistory() {
  if (!historyPast.length || draft) return;
  historyFuture.push(createSnapshot());
  const prev = historyPast.pop();
  applySnapshot(prev);
}
function redoHistory() {
  if (!historyFuture.length || draft) return;
  historyPast.push(createSnapshot());
  const next = historyFuture.pop();
  applySnapshot(next);
}

function allPhysicalTiles() {
  const editIdx = draft && typeof draft.editIndex === "number" ? draft.editIndex : null;
  const activeMelds = editIdx === null ? melds : melds.filter((_, idx) => idx !== editIdx);
  return [
    ...hand,
    ...activeMelds.flatMap(m => m.tiles),
    ...(draft?.tiles || []),
    ...doraIndicators,
    ...uraDoraIndicators
  ];
}
function countOf(code) {
  const target = normalizedCode(code);
  return allPhysicalTiles().filter(item => normalizedCode(item) === target).length;
}
function targetHandCount() { return 14 - melds.length * 3; }

function setValidationMessage(type, text, details=[]) {
  validationMessage.className = `validation-message${type ? ` ${type}` : ""}`;
  validationMessage.replaceChildren();
  const main = document.createElement("div");
  main.textContent = text;
  validationMessage.append(main);
  if (details.length) {
    const ul = document.createElement("ul");
    ul.className = "validation-list";
    details.forEach(item => {
      const li = document.createElement("li");
      li.textContent = item;
      ul.append(li);
    });
    validationMessage.append(ul);
  }
}

function collectInputIssues({ requirePython=true } = {}) {
  const issues = [];
  const target = targetHandCount();
  if (draft) {
    issues.push(draft.editIndex !== null && draft.editIndex !== undefined
      ? "編集中の副露を「変更を保存」または「キャンセル」してください。"
      : "作成中の副露を「副露を確定」または「キャンセル」してください。");
  }
  if (hand.length < target) {
    issues.push(`手牌があと ${target - hand.length} 枚足りません（現在 ${hand.length} / ${target}枚）。`);
  } else if (hand.length > target) {
    issues.push(`手牌が ${hand.length - target} 枚多すぎます（現在 ${hand.length} / ${target}枚）。`);
  }
  if (hand.length > 0 && winIndex === null) {
    issues.push("手牌の中から和了牌を1枚タップして指定してください。");
  }
  if (requirePython && !pythonReady) {
    issues.push("Pythonの準備ができていません。少し待つかページを再読み込みしてください。");
  }
  return issues;
}

function tileSortKey(code) {
  const normalized = normalizedCode(code);
  const suitOrder = {m:0, p:1, s:2, z:3};
  const rank = Number(normalized[0]);
  // 赤5は通常の5の直後に配置する。
  const redOrder = code.endsWith("r") ? 1 : 0;
  return [suitOrder[normalized[1]], rank, redOrder];
}
function sortHand() {
  if (hand.length < 2) return;
  const indexed = hand.map((code, originalIndex) => ({code, originalIndex}));
  indexed.sort((a, b) => {
    const ka = tileSortKey(a.code);
    const kb = tileSortKey(b.code);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i]) return ka[i] - kb[i];
    }
    return a.originalIndex - b.originalIndex;
  });
  const changed = indexed.some((item, i) => item.originalIndex !== i);
  if (!changed) return;
  pushHistory();
  if (winIndex !== null) {
    winIndex = indexed.findIndex(item => item.originalIndex === winIndex);
  }
  hand = indexed.map(item => item.code);
  render();
}
function moveHandTile(fromIndex, toIndex) {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= hand.length || toIndex >= hand.length) {
    return false;
  }
  pushHistory();
  const [moved] = hand.splice(fromIndex, 1);
  hand.splice(toIndex, 0, moved);
  if (winIndex !== null) {
    if (winIndex === fromIndex) {
      winIndex = toIndex;
    } else if (fromIndex < winIndex && winIndex <= toIndex) {
      winIndex -= 1;
    } else if (toIndex <= winIndex && winIndex < fromIndex) {
      winIndex += 1;
    }
  }
  return true;
}
function moveMeld(fromIndex, toIndex) {
  if (draft) return;
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= melds.length || toIndex >= melds.length) {
    return;
  }
  pushHistory();
  const [moved] = melds.splice(fromIndex, 1);
  melds.splice(toIndex, 0, moved);
  render();
}
function addTile(code) {
  if (countOf(code) >= TILE_LIMIT) return;
  if (draft) {
    if (draft.tiles.length >= draft.size) return;
    draft.tiles.push(code);
  } else if (inputMode === "dora") {
    if (doraIndicators.length >= 5) return;
    pushHistory();
    doraIndicators.push(code);
  } else if (inputMode === "ura") {
    if (uraDoraIndicators.length >= 5) return;
    pushHistory();
    uraDoraIndicators.push(code);
  } else {
    if (hand.length >= targetHandCount()) return;
    pushHistory();
    hand.push(code);
  }
  render();
}
function removeHandTile(index) {
  pushHistory();
  hand.splice(index, 1);
  if (winIndex === index) winIndex = null;
  else if (winIndex !== null && winIndex > index) winIndex--;
  render();
}
function removeMeld(index) {
  if (draft) return;
  pushHistory();
  melds.splice(index, 1);
  winIndex = null;
  render();
}
function startEditMeld(index) {
  if (draft) return;
  const meld = melds[index];
  if (!meld) return;
  const isKakan = meld.type === "kakan";
  draft = {
    type: meld.type,
    size: isKakan ? 4 : MELD_META[meld.type].size,
    opened: meld.opened,
    tiles: [...meld.tiles],
    targetIndex: null,
    editIndex: index
  };
  inputMode = "hand";
  render();
  meldEditor.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
function makeTileImage(code, className="") {
  const img = document.createElement("img");
  img.src = imagePath(code);
  img.alt = TILE_NAMES[code];
  img.draggable = false;
  if (className) img.className = className;
  return img;
}

// --- Hand drag-and-drop sorting (PC mouse + iPhone touch) ---
function clearDropIndicators() {
  handArea.querySelectorAll(".hand-tile-wrap").forEach(el => {
    el.classList.remove("drop-before", "drop-after");
  });
}
function findDropTarget(clientX, clientY) {
  const items = Array.from(handArea.querySelectorAll(".hand-tile-wrap"));
  if (!items.length) return null;
  let best = null;
  let bestScore = Infinity;
  for (const el of items) {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = Math.abs(clientX - cx);
    const dy = Math.abs(clientY - cy);
    const rowPenalty = clientY >= rect.top - 10 && clientY <= rect.bottom + 10 ? 0 : dy * 3;
    const score = dx + dy + rowPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = {
        index: Number(el.dataset.index),
        element: el,
        placement: clientX < cx ? "before" : "after"
      };
    }
  }
  return best;
}
function updateDragVisual(clientX, clientY) {
  if (!dragState || !dragState.active) return;
  if (dragState.ghost) {
    dragState.ghost.style.left = `${clientX}px`;
    dragState.ghost.style.top = `${clientY}px`;
  }
  clearDropIndicators();
  const target = findDropTarget(clientX, clientY);
  dragState.dropTarget = target;
  if (!target) return;
  let toIndex = target.placement === "after" ? target.index + 1 : target.index;
  if (dragState.fromIndex < toIndex) toIndex -= 1;
  dragState.toIndex = toIndex;
  if (target.index !== dragState.fromIndex) {
    target.element.classList.add(target.placement === "before" ? "drop-before" : "drop-after");
  }
}
function beginHandDrag(state) {
  if (state.active || hand.length < 2) return;
  state.active = true;
  state.wrap.classList.add("dragging");
  handArea.classList.add("is-dragging");
  const rect = state.wrap.getBoundingClientRect();
  const ghost = document.createElement("div");
  ghost.className = `hand-drag-ghost${winIndex === state.fromIndex ? " winning" : ""}`;
  ghost.style.width = `${rect.width}px`;
  ghost.style.left = `${state.currentX}px`;
  ghost.style.top = `${state.currentY}px`;
  ghost.append(makeTileImage(hand[state.fromIndex]));
  document.body.append(ghost);
  state.ghost = ghost;
  if (navigator.vibrate) {
    try { navigator.vibrate(12); } catch (_) {}
  }
  updateDragVisual(state.currentX, state.currentY);
}
function cleanupHandDrag(commit) {
  if (!dragState) return;
  const state = dragState;
  dragState = null;
  if (state.longPressTimer !== null) {
    clearTimeout(state.longPressTimer);
  }
  window.removeEventListener("pointermove", onGlobalPointerMove);
  window.removeEventListener("pointerup", onGlobalPointerUp);
  window.removeEventListener("pointercancel", onGlobalPointerCancel);
  window.removeEventListener("touchmove", onGlobalTouchMove);
  clearDropIndicators();
  handArea.classList.remove("is-dragging");
  state.wrap?.classList.remove("dragging");
  state.ghost?.remove();

  if (state.active) {
    suppressNextHandClick = true;
    setTimeout(() => { suppressNextHandClick = false; }, 120);
    if (commit && state.toIndex !== null && state.toIndex !== state.fromIndex) {
      if (moveHandTile(state.fromIndex, state.toIndex)) {
        render();
      }
    }
  }
}
function onGlobalTouchMove(event) {
  if (dragState && dragState.active) {
    event.preventDefault();
  }
}
function onGlobalPointerMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  dragState.currentX = event.clientX;
  dragState.currentY = event.clientY;
  const dx = event.clientX - dragState.startX;
  const dy = event.clientY - dragState.startY;
  const distance = Math.hypot(dx, dy);

  if (!dragState.active) {
    if (dragState.pointerType === "mouse") {
      if (distance >= MOUSE_DRAG_THRESHOLD) {
        beginHandDrag(dragState);
      }
    } else if (distance >= TOUCH_CANCEL_THRESHOLD) {
      cleanupHandDrag(false);
    }
    return;
  }
  event.preventDefault();
  updateDragVisual(event.clientX, event.clientY);
}
function onGlobalPointerUp(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  cleanupHandDrag(true);
}
function onGlobalPointerCancel(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  cleanupHandDrag(false);
}
function startHandPointerDown(event, index, wrap) {
  if (hand.length < 2) return;
  if (event.target.closest(".tile-remove")) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (dragState) cleanupHandDrag(false);

  const state = {
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    fromIndex: index,
    toIndex: index,
    startX: event.clientX,
    startY: event.clientY,
    currentX: event.clientX,
    currentY: event.clientY,
    wrap,
    ghost: null,
    dropTarget: null,
    active: false,
    longPressTimer: null
  };
  dragState = state;

  if (event.pointerType !== "mouse") {
    state.longPressTimer = setTimeout(() => {
      if (dragState === state) beginHandDrag(state);
    }, TOUCH_LONG_PRESS_MS);
  }

  window.addEventListener("pointermove", onGlobalPointerMove, { passive: false });
  window.addEventListener("pointerup", onGlobalPointerUp);
  window.addEventListener("pointercancel", onGlobalPointerCancel);
  window.addEventListener("touchmove", onGlobalTouchMove, { passive: false });
}

function renderHand() {
  handArea.replaceChildren();
  handArea.classList.toggle("empty", hand.length === 0);
  if (!hand.length) {
    const empty = document.createElement("span");
    empty.className = "empty-message";
    empty.textContent = "下の牌をタップして追加";
    handArea.append(empty);
  }
  hand.forEach((code, index) => {
    const wrap = document.createElement("div");
    wrap.className = `hand-tile-wrap${winIndex === index ? " winning" : ""}`;
    wrap.dataset.index = String(index);
    wrap.addEventListener("pointerdown", event => startHandPointerDown(event, index, wrap));
    wrap.addEventListener("contextmenu", event => {
      if (dragState && dragState.active) event.preventDefault();
    });

    const select = document.createElement("button");
    select.type = "button";
    select.className = "hand-tile";
    select.title = `${TILE_NAMES[code]}を和了牌に指定（ドラッグで並べ替え）`;
    select.setAttribute("aria-label", `${TILE_NAMES[code]}を和了牌に指定`);
    select.append(makeTileImage(code));
    select.addEventListener("click", () => {
      if (suppressNextHandClick) return;
      winIndex = winIndex === index ? null : index;
      renderHand();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "tile-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `${TILE_NAMES[code]}を削除`);
    remove.addEventListener("click", () => removeHandTile(index));
    wrap.append(select, remove);
    handArea.append(wrap);
  });

  const target = targetHandCount();
  const remaining = Math.max(0, target - hand.length);
  const ratio = target > 0 ? Math.min(100, Math.round((hand.length / target) * 100)) : 0;
  countLabel.textContent = remaining === 0 && hand.length === target
    ? `${hand.length} / ${target}枚（入力完了）`
    : `${hand.length} / ${target}枚（あと${remaining}枚）`;
  countLabel.classList.toggle("complete", remaining === 0 && hand.length === target);
  progressBar.style.width = `${ratio}%`;
  progressBar.classList.toggle("complete", remaining === 0 && hand.length === target);

  undoButton.disabled = Boolean(draft) || historyPast.length === 0;
  redoButton.disabled = Boolean(draft) || historyFuture.length === 0;
  document.querySelector("#winning-tile-label").textContent =
    winIndex === null ? "未選択" : TILE_NAMES[hand[winIndex]];
}

function renderMelds() {
  const list = document.querySelector("#meld-list");
  list.replaceChildren();
  document.querySelector("#meld-count").textContent = `${melds.length}組`;
  if (!melds.length) {
    const empty = document.createElement("p");
    empty.className = "empty-message";
    empty.textContent = "副露はまだありません（門前の場合は空欄のまま）";
    list.append(empty);
  }
  const isEditing = Boolean(draft);
  melds.forEach((meld, index) => {
    const row = document.createElement("div");
    row.className = `meld-row${draft && draft.editIndex === index ? " is-editing" : ""}`;

    const info = document.createElement("div");
    info.className = "meld-info";

    const label = document.createElement("span");
    const badgeClass = meld.type === "ankan" ? " ankan" : meld.type === "kakan" ? " kakan" : "";
    label.className = `meld-badge${badgeClass}`;
    label.textContent = `${MELD_META[meld.type].label}${meld.opened ? "" : "（暗）"}`;

    const tiles = document.createElement("div");
    tiles.className = "meld-tiles";
    meld.tiles.forEach((code, tileIndex) => {
      let cls = "";
      if (meld.type === "kakan" && tileIndex === 3) cls = "kakan-added";
      else if (meld.type === "ankan" && (tileIndex === 0 || tileIndex === 3)) cls = "ankan-hidden";
      tiles.append(makeTileImage(code, cls));
    });
    info.append(label, tiles);

    const actions = document.createElement("div");
    actions.className = "meld-actions";

    const moveUp = document.createElement("button");
    moveUp.type = "button";
    moveUp.className = "meld-move-btn";
    moveUp.textContent = "↑";
    moveUp.title = "上へ移動";
    moveUp.setAttribute("aria-label", `${MELD_META[meld.type].label}を前へ移動`);
    moveUp.disabled = isEditing || index === 0;
    moveUp.addEventListener("click", () => moveMeld(index, index - 1));

    const moveDown = document.createElement("button");
    moveDown.type = "button";
    moveDown.className = "meld-move-btn";
    moveDown.textContent = "↓";
    moveDown.title = "下へ移動";
    moveDown.setAttribute("aria-label", `${MELD_META[meld.type].label}を後へ移動`);
    moveDown.disabled = isEditing || index === melds.length - 1;
    moveDown.addEventListener("click", () => moveMeld(index, index + 1));

    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "button button-light meld-edit-btn";
    edit.textContent = "編集";
    edit.disabled = isEditing;
    edit.addEventListener("click", () => startEditMeld(index));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button button-light meld-remove-btn";
    remove.textContent = "削除";
    remove.disabled = isEditing;
    remove.addEventListener("click", () => removeMeld(index));

    actions.append(moveUp, moveDown, edit, remove);
    row.append(info, actions);
    list.append(row);
  });
}

function renderIndicatorList(elementId, items) {
  const area = document.querySelector(elementId);
  area.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("span");
    empty.className = "empty-message";
    empty.textContent = "未入力";
    area.append(empty);
    return;
  }
  items.forEach((code, index) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "indicator-tile";
    item.title = `${TILE_NAMES[code]}を削除`;
    item.append(makeTileImage(code));
    item.addEventListener("click", () => {
      pushHistory();
      items.splice(index, 1);
      render();
    });
    area.append(item);
  });
}
function renderIndicators() {
  renderIndicatorList("#dora-list", doraIndicators);
  renderIndicatorList("#ura-list", uraDoraIndicators);
  document.querySelectorAll("[data-input-mode]").forEach(button => {
    button.classList.toggle("active", button.dataset.inputMode === inputMode);
  });
  const help = {
    hand: "牌をタップして手牌に追加",
    dora: `牌をタップしてドラ表示牌に追加（${doraIndicators.length}/5枚）`,
    ura: `牌をタップして裏ドラ表示牌に追加（${uraDoraIndicators.length}/5枚）`
  };
  document.querySelector("#palette-help").textContent = help[inputMode];
}

function renderDraft() {
  if (!draft) {
    meldEditor.classList.add("hidden");
    return;
  }
  const isEditing = typeof draft.editIndex === "number";
  meldEditor.classList.remove("hidden");
  document.querySelector("#meld-editor-title").textContent = isEditing ? "副露を編集" : "副露を追加";
  document.querySelector("#confirm-meld-btn").textContent = isEditing ? "変更を保存" : "副露を確定";

  document.querySelectorAll("[data-meld-type]").forEach(button => {
    const type = button.dataset.meldType;
    button.classList.toggle("active", type === draft.type);
    if (isEditing) {
      button.disabled = type === "kakan" && draft.type !== "kakan";
    } else {
      button.disabled = type === "kakan" && !melds.some(meld => meld.type === "pon");
    }
  });
  const meta = MELD_META[draft.type];
  const targetWrap = document.querySelector("#kakan-target-wrap");
  const targetSelect = document.querySelector("#kakan-target");
  const showKakanTarget = draft.type === "kakan" && !isEditing;
  targetWrap.classList.toggle("hidden", !showKakanTarget);
  if (showKakanTarget) {
    targetSelect.replaceChildren();
    melds.forEach((meld, index) => {
      if (meld.type !== "pon") return;
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = `${meld.tiles.map(code => TILE_NAMES[code]).join("・")}のポン`;
      targetSelect.append(option);
    });
    if (draft.targetIndex === null || !melds[draft.targetIndex] || melds[draft.targetIndex].type !== "pon") {
      draft.targetIndex = targetSelect.options.length ? Number(targetSelect.options[0].value) : null;
    }
    if (draft.targetIndex !== null) targetSelect.value = String(draft.targetIndex);
  }
  if (draft.type === "kakan" && isEditing) {
    document.querySelector("#meld-editor-hint").textContent = "加槓の4枚を同じ牌で選び直してください。";
  } else if (draft.type === "kakan") {
    document.querySelector("#meld-editor-hint").textContent = "既存のポンを選び、同じ牌を1枚追加してください。";
  } else {
    document.querySelector("#meld-editor-hint").textContent = `${meta.label}：${meta.size}枚を選択してください（現在 ${draft.tiles.length}/${meta.size}枚）。`;
  }
  meldDraftArea.replaceChildren();
  if (!draft.tiles.length) meldDraftArea.textContent = "副露牌を選択してください";
  draft.tiles.forEach((code, index) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "draft-tile";
    item.append(makeTileImage(code));
    item.title = "タップして副露候補から削除";
    item.addEventListener("click", () => {
      draft.tiles.splice(index, 1);
      render();
    });
    meldDraftArea.append(item);
  });
  document.querySelector("#confirm-meld-btn").disabled = !isDraftValid();
}
function isDraftValid() {
  if (!draft || draft.tiles.length !== draft.size) return false;
  const codes = draft.tiles.map(normalizedCode);
  const isEditing = typeof draft.editIndex === "number";
  if (draft.type === "kakan" && !isEditing) {
    const target = melds[draft.targetIndex];
    return Boolean(target && target.type === "pon" && codes[0] === normalizedCode(target.tiles[0]));
  }
  if (draft.type === "chi") {
    if (codes.some(code => code.endsWith("z"))) return false;
    const suits = new Set(codes.map(code => code.slice(-1)));
    const ranks = codes.map(code => Number(code[0])).sort((a,b)=>a-b);
    return suits.size === 1 && ranks[1] === ranks[0]+1 && ranks[2] === ranks[1]+1;
  }
  return codes.every(code => code === codes[0]);
}

function renderPalette() {
  palette.replaceChildren();
  TILE_GROUPS[activeSuit].forEach(code => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tile-button";
    const used = countOf(code);
    const destinationFull = draft ? draft.tiles.length >= draft.size :
      inputMode === "dora" ? doraIndicators.length >= 5 :
      inputMode === "ura" ? uraDoraIndicators.length >= 5 : hand.length >= targetHandCount();
    button.disabled = used >= TILE_LIMIT || destinationFull;
    button.append(makeTileImage(code));

    if (used > 0) {
      const badge = document.createElement("span");
      badge.className = `tile-count-badge${used >= TILE_LIMIT ? " full" : ""}`;
      badge.textContent = used >= TILE_LIMIT ? "済" : `${used}`;
      badge.setAttribute("aria-label", `使用中 ${used}枚`);
      button.append(badge);
    }

    const name = document.createElement("span");
    name.className = "tile-name";
    name.textContent = TILE_NAMES[code];
    button.append(name);
    button.addEventListener("click", () => addTile(code));
    palette.append(button);
  });
}

function render() {
  document.querySelector("#result-panel").classList.add("hidden");
  renderHand();
  renderMelds();
  renderDraft();
  renderIndicators();
  renderPalette();
  const issues = collectInputIssues({ requirePython: false });
  if (!hand.length && !melds.length) {
    setValidationMessage("", "手牌・和了牌・条件を入力してください。");
  } else if (issues.length) {
    setValidationMessage("warning", "入力がまだ完了していません：", issues);
  } else {
    setValidationMessage("ok", "入力準備が完了しました。「点数を計算する」または「入力内容を確認」を押してください。");
  }
}

// --- Confirmation Modal ---
function openConfirmModal() {
  const body = document.querySelector("#confirm-modal-body");
  body.replaceChildren();

  const handSec = document.createElement("div");
  handSec.className = "confirm-section";
  const handTitle = document.createElement("h3");
  handTitle.textContent = `手牌（${hand.length} / ${targetHandCount()}枚）`;
  handSec.append(handTitle);
  const handTiles = document.createElement("div");
  handTiles.className = "confirm-tiles";
  if (!hand.length) {
    const empty = document.createElement("span");
    empty.className = "empty-message";
    empty.textContent = "未入力";
    handTiles.append(empty);
  } else {
    hand.forEach((code, idx) => {
      handTiles.append(makeTileImage(code, idx === winIndex ? "confirm-winning" : ""));
    });
  }
  handSec.append(handTiles);
  const winNote = document.createElement("p");
  winNote.className = "confirm-meta";
  winNote.textContent = `和了牌：${winIndex === null ? "未選択" : TILE_NAMES[hand[winIndex]]}`;
  handSec.append(winNote);
  body.append(handSec);

  const meldSec = document.createElement("div");
  meldSec.className = "confirm-section";
  const meldTitle = document.createElement("h3");
  meldTitle.textContent = `副露（${melds.length}組）`;
  meldSec.append(meldTitle);
  if (!melds.length) {
    const empty = document.createElement("p");
    empty.className = "empty-message";
    empty.textContent = "門前（副露なし）";
    meldSec.append(empty);
  } else {
    melds.forEach(meld => {
      const row = document.createElement("div");
      row.className = "confirm-meld-row";
      const badge = document.createElement("span");
      badge.className = `meld-badge${meld.type === "ankan" ? " ankan" : meld.type === "kakan" ? " kakan" : ""}`;
      badge.textContent = `${MELD_META[meld.type].label}${meld.opened ? "" : "（暗）"}`;
      const imgs = document.createElement("div");
      imgs.className = "confirm-tiles";
      meld.tiles.forEach(code => imgs.append(makeTileImage(code)));
      row.append(badge, imgs);
      meldSec.append(row);
    });
  }
  body.append(meldSec);

  const doraSec = document.createElement("div");
  doraSec.className = "confirm-section";
  const doraTitle = document.createElement("h3");
  doraTitle.textContent = "ドラ・裏ドラ表示牌";
  doraSec.append(doraTitle);
  const doraLine = document.createElement("p");
  doraLine.className = "confirm-meta";
  doraLine.textContent = `ドラ：${doraIndicators.length ? doraIndicators.map(c => TILE_NAMES[c]).join("・") : "なし"} ／ 裏ドラ：${uraDoraIndicators.length ? uraDoraIndicators.map(c => TILE_NAMES[c]).join("・") : "なし"}`;
  doraSec.append(doraLine);
  body.append(doraSec);

  const condSec = document.createElement("div");
  condSec.className = "confirm-section";
  const condTitle = document.createElement("h3");
  condTitle.textContent = "和了条件";
  condSec.append(condTitle);
  const method = document.querySelector("#win-method").value === "tsumo" ? "ツモ" : "ロン";
  const pWind = WIND_NAMES[document.querySelector("#player-wind").value] || "";
  const rWind = WIND_NAMES[document.querySelector("#round-wind").value] || "";
  const honba = Number(document.querySelector("#honba").value || 0);
  const kyotaku = Number(document.querySelector("#kyotaku").value || 0);
  const checks = CONDITION_LABELS.filter(([id]) => document.querySelector(`#${id}`).checked).map(([, label]) => label);
  const condText = document.createElement("p");
  condText.className = "confirm-meta";
  condText.textContent = `${method} ／ 自風：${pWind} ／ 場風：${rWind} ／ ${honba}本場 ／ 供託${kyotaku}本${checks.length ? ` ／ ${checks.join("・")}` : ""}`;
  condSec.append(condText);
  body.append(condSec);

  const issues = collectInputIssues({ requirePython: true });
  if (issues.length) {
    const warn = document.createElement("div");
    warn.className = "validation-message error";
    const title = document.createElement("div");
    title.textContent = "計算前に確認が必要な項目があります：";
    const ul = document.createElement("ul");
    ul.className = "validation-list";
    issues.forEach(msg => {
      const li = document.createElement("li");
      li.textContent = msg;
      ul.append(li);
    });
    warn.append(title, ul);
    body.append(warn);
  }
  document.querySelector("#modal-calc-btn").disabled = issues.length > 0;

  confirmModal.classList.remove("hidden");
  document.body.classList.add("modal-open");
}
function closeConfirmModal() {
  confirmModal.classList.add("hidden");
  document.body.classList.remove("modal-open");
}

document.querySelectorAll("[data-input-mode]").forEach(button => {
  button.addEventListener("click", () => {
    if (draft) return;
    inputMode = button.dataset.inputMode;
    renderIndicators();
    renderPalette();
  });
});
document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => {
    activeSuit = tab.dataset.suit;
    document.querySelectorAll(".tab").forEach(item => item.classList.toggle("active", item === tab));
    renderPalette();
  });
});
document.querySelector("#sort-hand-btn").addEventListener("click", sortHand);
undoButton.addEventListener("click", undoHistory);
redoButton.addEventListener("click", redoHistory);
document.querySelector("#clear-btn").addEventListener("click", () => {
  cleanupHandDrag(false);
  if (hand.length || melds.length || doraIndicators.length || uraDoraIndicators.length) {
    pushHistory();
  }
  hand = []; melds = []; doraIndicators = []; uraDoraIndicators = [];
  draft = null; winIndex = null; inputMode = "hand";
  document.querySelector("#honba").value = "0";
  document.querySelector("#kyotaku").value = "0";
  document.querySelector("#win-method").value = "ron";
  document.querySelector("#player-wind").value = "1z";
  document.querySelector("#round-wind").value = "1z";
  ["riichi", "double-riichi", "ippatsu", "rinshan", "chankan", "haitei", "houtei"].forEach(id => {
    document.querySelector(`#${id}`).checked = false;
  });
  document.querySelector("#result-panel").classList.add("hidden");
  render();
});
document.querySelector("#add-meld-btn").addEventListener("click", () => {
  if (melds.length >= 4 || draft) return;
  draft = {type:"chi", size:3, opened:true, tiles:[], targetIndex:null, editIndex:null};
  inputMode = "hand";
  render();
});
document.querySelectorAll("[data-meld-type]").forEach(button => {
  button.addEventListener("click", () => {
    if (!draft) return;
    const isEditing = typeof draft.editIndex === "number";
    const type = button.dataset.meldType;
    const meta = MELD_META[type];
    draft.type = type;
    draft.size = isEditing && type === "kakan" ? 4 : meta.size;
    draft.opened = meta.open;
    draft.tiles = [];
    render();
  });
});
document.querySelector("#cancel-meld-btn").addEventListener("click", () => {
  draft = null;
  render();
});
document.querySelector("#kakan-target").addEventListener("change", event => {
  if (!draft || draft.type !== "kakan") return;
  draft.targetIndex = Number(event.target.value);
  renderDraft();
});
document.querySelector("#confirm-meld-btn").addEventListener("click", () => {
  if (!isDraftValid()) return;
  pushHistory();
  const isEditing = typeof draft.editIndex === "number";
  if (isEditing) {
    melds[draft.editIndex] = {
      type: draft.type,
      opened: draft.opened,
      tiles: [...draft.tiles]
    };
  } else if (draft.type === "kakan") {
    const target = melds[draft.targetIndex];
    target.type = "kakan";
    target.opened = true;
    target.tiles = [...target.tiles, ...draft.tiles];
  } else {
    if (melds.length >= 4) return;
    melds.push({type:draft.type, opened:draft.opened, tiles:[...draft.tiles]});
  }
  draft = null;
  if (!isEditing) winIndex = null;
  inputMode = "hand";
  render();
});

document.querySelector("#preview-btn").addEventListener("click", openConfirmModal);
document.querySelector("#close-modal-btn").addEventListener("click", closeConfirmModal);
document.querySelector("#modal-back-btn").addEventListener("click", closeConfirmModal);
confirmModal.addEventListener("click", event => {
  if (event.target.dataset.closeModal === "true") closeConfirmModal();
});
document.querySelector("#modal-calc-btn").addEventListener("click", async () => {
  closeConfirmModal();
  await executeCalculation();
});

window.addEventListener("keydown", event => {
  if (event.key === "Escape" && !confirmModal.classList.contains("hidden")) {
    closeConfirmModal();
    return;
  }
  const tag = event.target?.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;
  if (event.key.toLowerCase() === "z" && !event.shiftKey) {
    event.preventDefault();
    undoHistory();
  } else if (event.key.toLowerCase() === "y" || (event.key.toLowerCase() === "z" && event.shiftKey)) {
    event.preventDefault();
    redoHistory();
  }
});

function formatPoints(value) {
  return `${Number(value || 0).toLocaleString("ja-JP")}点`;
}
function getLimitInfo(result) {
  const han = Number(result.han || 0);
  const fu = Number(result.fu || 0);
  if (result.is_yakuman) {
    const mult = Math.max(1, Math.round(han / 13));
    if (mult === 1) return { label: "役満", cls: "yakuman" };
    if (mult === 2) return { label: "ダブル役満", cls: "yakuman" };
    if (mult === 3) return { label: "トリプル役満", cls: "yakuman" };
    return { label: `${mult}倍役満`, cls: "yakuman" };
  }
  if (han >= 13) return { label: "数え役満", cls: "yakuman" };
  if (han >= 11) return { label: "三倍満", cls: "sanbaiman" };
  if (han >= 8) return { label: "倍満", cls: "baiman" };
  if (han >= 6) return { label: "跳満", cls: "haneman" };
  if (han >= 5 || (han === 4 && fu >= 40) || (han === 3 && fu >= 70)) {
    return { label: "満貫", cls: "mangan" };
  }
  return null;
}

function addPaymentRow(container, label, value, isTotal=false) {
  const row = document.createElement("div");
  row.className = `payment-row${isTotal ? " total" : ""}`;
  const left = document.createElement("span");
  left.textContent = label;
  const right = document.createElement("strong");
  right.textContent = value;
  row.append(left, right);
  container.append(row);
}

function renderResult(result) {
  const panel = document.querySelector("#result-panel");
  panel.classList.remove("hidden");

  const limit = getLimitInfo(result);
  const badge = document.querySelector("#result-limit-badge");
  if (limit) {
    badge.textContent = limit.label;
    badge.className = `limit-badge ${limit.cls}`;
  } else {
    badge.textContent = "";
    badge.className = "limit-badge hidden";
  }

  const hanFu = result.is_yakuman
    ? (limit ? limit.label : "役満")
    : `${result.han}翻 ${result.fu}符`;
  document.querySelector("#result-han-fu").textContent = hanFu;

  const cost = result.cost || {};
  const points = document.querySelector("#result-points");
  const mainBase = Number(cost.main || 0);
  const mainBonus = Number(cost.main_bonus || 0);
  const addBase = Number(cost.additional || 0);
  const addBonus = Number(cost.additional_bonus || 0);
  const mainPayment = mainBase + mainBonus;
  const additionalPayment = addBase + addBonus;
  let scoreLine = "";
  if (result.win_method === "ron") {
    scoreLine = `放銃者 ${formatPoints(mainPayment)}`;
  } else if (result.winner_is_dealer) {
    scoreLine = `子3人 各${formatPoints(mainPayment)}`;
  } else {
    scoreLine = `親 ${formatPoints(mainPayment)} ／ 子2人 各${formatPoints(additionalPayment)}`;
  }
  points.textContent = scoreLine;

  const openLabel = result.is_open_hand === undefined ? "" : (result.is_open_hand ? " ／ 副露あり" : " ／ 門前");
  const detailText = `${result.win_method === "tsumo" ? "ツモ和了" : "ロン和了"} ／ ${result.winner_is_dealer ? "親" : "子"}${openLabel}`;
  document.querySelector("#result-detail").textContent = detailText;

  // Yaku details
  const yakuList = document.querySelector("#result-yaku");
  yakuList.replaceChildren();
  const yakuDetails = Array.isArray(result.yaku_details) && result.yaku_details.length
    ? result.yaku_details
    : (result.yaku || []).map(name => ({
        name,
        han: null,
        is_yakuman: Boolean(result.is_yakuman),
        is_dora: ["ドラ", "裏ドラ", "赤ドラ"].includes(name)
      }));
  yakuDetails.forEach(item => {
    const li = document.createElement("li");
    li.className = "result-yaku-item";
    const nameEl = document.createElement("span");
    nameEl.textContent = item.name;
    const hanEl = document.createElement("span");
    hanEl.className = `result-yaku-han${item.is_yakuman ? " yakuman" : item.is_dora ? " dora" : ""}`;
    if (item.is_yakuman) {
      const mult = Math.max(1, Math.round(Number(item.han || 13) / 13));
      hanEl.textContent = mult > 1 ? `${mult}倍役満` : "役満";
    } else if (item.han !== null && item.han !== undefined) {
      hanEl.textContent = `${item.han}翻`;
    } else {
      hanEl.textContent = "";
    }
    li.append(nameEl, hanEl);
    yakuList.append(li);
  });

  // Dora breakdown
  const doraBox = document.querySelector("#result-dora");
  doraBox.replaceChildren();
  const dora = result.dora_breakdown || { dora: 0, ura: 0, aka: 0, total: 0 };
  [
    ["ドラ", Number(dora.dora || 0)],
    ["裏ドラ", Number(dora.ura || 0)],
    ["赤ドラ", Number(dora.aka || 0)]
  ].forEach(([label, count]) => {
    const row = document.createElement("div");
    row.className = "dora-row";
    const l = document.createElement("span");
    l.textContent = label;
    const r = document.createElement("strong");
    r.textContent = `${count}翻`;
    row.append(l, r);
    doraBox.append(row);
  });
  const doraTotalRow = document.createElement("div");
  doraTotalRow.className = "dora-row total";
  const dtL = document.createElement("span");
  dtL.textContent = "ドラ合計";
  const dtR = document.createElement("strong");
  dtR.textContent = `${Number(dora.total || 0)}翻`;
  doraTotalRow.append(dtL, dtR);
  doraBox.append(doraTotalRow);

  // Fu breakdown
  const fuList = document.querySelector("#result-fu");
  fuList.replaceChildren();
  const fuDetails = result.fu_details || [];
  const rawFu = result.fu_raw_total !== undefined
    ? Number(result.fu_raw_total)
    : fuDetails.reduce((acc, item) => acc + Number(item.fu || 0), 0);
  document.querySelector("#result-fu-summary").textContent = result.is_yakuman
    ? "役満（符計算なし）"
    : fuDetails.length
      ? `合計 ${rawFu}符 → ${result.fu}符`
      : `${result.fu}符`;
  if (!fuDetails.length) {
    const li = document.createElement("li");
    li.className = "fu-chip";
    li.textContent = result.is_yakuman ? "役満のため符計算なし" : "符の詳細なし";
    fuList.append(li);
  } else {
    fuDetails.forEach(item => {
      const li = document.createElement("li");
      li.className = "fu-chip";
      li.textContent = `${item.reason} ${item.fu}符`;
      fuList.append(li);
    });
  }

  // Payment breakdown
  const paymentBox = document.querySelector("#result-payment");
  paymentBox.replaceChildren();
  const honba = Number(result.honba || 0);
  const kyotaku = Number(result.kyotaku || 0);
  const honbaTotal = honba * 300;
  const kyotakuTotal = kyotaku * 1000;
  if (result.win_method === "ron") {
    addPaymentRow(paymentBox, "和了点（本体）", formatPoints(mainBase));
  } else if (result.winner_is_dealer) {
    addPaymentRow(paymentBox, "子3人（本体）", `各 ${formatPoints(mainBase)}`);
  } else {
    addPaymentRow(paymentBox, "親（本体）", formatPoints(mainBase));
    addPaymentRow(paymentBox, "子2人（本体）", `各 ${formatPoints(addBase)}`);
  }
  if (honba > 0) {
    const honbaLabel = result.win_method === "ron"
      ? `${honba}本場（積み棒）`
      : `${honba}本場（各+${formatPoints(honba * 100)}）`;
    addPaymentRow(paymentBox, honbaLabel, `+${formatPoints(honbaTotal)}`);
  }
  if (kyotaku > 0) {
    addPaymentRow(paymentBox, `供託リーチ棒 ${kyotaku}本`, `+${formatPoints(kyotakuTotal)}`);
  }
  const totalAmount = cost.total !== undefined ? Number(cost.total) : mainPayment + (result.win_method === "ron" ? 0 : result.winner_is_dealer ? mainPayment * 2 : additionalPayment * 2) + kyotakuTotal;
  addPaymentRow(paymentBox, "受取合計", formatPoints(totalAmount), true);

  // Build plain-text summary for clipboard copy
  const yakuSummary = yakuDetails.map(item => {
    if (item.is_yakuman) return item.name;
    return item.han !== null && item.han !== undefined ? `${item.name}(${item.han}翻)` : item.name;
  }).join("、");
  const copyLines = [
    `【麻雀 点数計算結果】`,
    `${limit && !result.is_yakuman ? `${limit.label} ` : ""}${hanFu}｜${scoreLine}`,
    detailText,
    `役：${yakuSummary || "なし"}`,
    `ドラ内訳：ドラ${dora.dora || 0} / 裏ドラ${dora.ura || 0} / 赤ドラ${dora.aka || 0}（計${dora.total || 0}翻）`,
    `受取合計：${formatPoints(totalAmount)}${honba ? `（${honba}本場含む）` : ""}${kyotaku ? `（供託${kyotaku}本含む）` : ""}`
  ];
  lastResultText = copyLines.join("\n");
  document.querySelector("#copy-status").textContent = "";
  const copyBtn = document.querySelector("#copy-result-btn");
  copyBtn.classList.remove("copied");
  copyBtn.textContent = "計算結果をコピー";
}

async function copyResultText() {
  if (!lastResultText) return;
  const status = document.querySelector("#copy-status");
  const btn = document.querySelector("#copy-result-btn");
  let copied = false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(lastResultText);
      copied = true;
    } catch (_) {
      copied = false;
    }
  }
  if (!copied) {
    const ta = document.createElement("textarea");
    ta.value = lastResultText;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    try {
      copied = document.execCommand("copy");
    } catch (_) {
      copied = false;
    }
    ta.remove();
  }
  if (copied) {
    btn.classList.add("copied");
    btn.textContent = "コピーしました";
    status.textContent = "クリップボードにコピーしました";
    setTimeout(() => {
      btn.classList.remove("copied");
      btn.textContent = "計算結果をコピー";
      status.textContent = "";
    }, 2400);
  } else {
    status.textContent = "コピーに失敗しました。手動で選択してコピーしてください。";
  }
}

async function executeCalculation() {
  const issues = collectInputIssues({ requirePython: true });
  if (issues.length) {
    setValidationMessage("error", "計算する前に次の項目を確認してください：", issues);
    validationMessage.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  const payload = {
    hand,
    melds,
    dora_indicators: doraIndicators,
    ura_dora_indicators: uraDoraIndicators,
    honba: Number(document.querySelector("#honba").value || 0),
    kyotaku: Number(document.querySelector("#kyotaku").value || 0),
    win_index: winIndex,
    win_method: document.querySelector("#win-method").value,
    player_wind: document.querySelector("#player-wind").value,
    round_wind: document.querySelector("#round-wind").value,
    riichi: document.querySelector("#riichi").checked,
    double_riichi: document.querySelector("#double-riichi").checked,
    ippatsu: document.querySelector("#ippatsu").checked,
    rinshan: document.querySelector("#rinshan").checked,
    chankan: document.querySelector("#chankan").checked,
    haitei: document.querySelector("#haitei").checked,
    houtei: document.querySelector("#houtei").checked
  };
  try {
    const result = await calculateHandValueWithPython(payload);
    setValidationMessage(result.ok ? "ok" : "error", result.message);
    if (result.ok) {
      renderResult(result);
    } else {
      document.querySelector("#result-panel").classList.add("hidden");
      validationMessage.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  } catch (error) {
    setValidationMessage("error", `計算中にエラーが発生しました: ${error.message}`);
    validationMessage.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

document.querySelector("#check-btn").addEventListener("click", executeCalculation);
document.querySelector("#copy-result-btn").addEventListener("click", copyResultText);

window.setPythonStatus = (text) => {
  const status = document.querySelector("#runtime-status");
  if (status && !pythonReady) {
    status.textContent = text;
  }
};
window.setPythonReady = (ready, message) => {
  pythonReady = ready;
  const status = document.querySelector("#runtime-status");
  if (status) {
    status.textContent = ready ? "Python準備完了" : "Python読込エラー";
    status.classList.toggle("ready", ready);
  }
  if (message && !ready) {
    setValidationMessage("error", message);
  }
};
render();
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(console.error));
}
