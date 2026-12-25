const PYODIDE_INDEX_URL = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
let pyodideInstance = null;

function reportStatus(text) {
  if (typeof window.setPythonStatus === "function") {
    window.setPythonStatus(text);
  } else {
    const el = document.querySelector("#runtime-status");
    if (el) el.textContent = text;
  }
}

function reportReady(ready, message) {
  if (typeof window.setPythonReady === "function") {
    window.setPythonReady(ready, message);
  } else {
    const el = document.querySelector("#runtime-status");
    if (el) {
      el.textContent = ready ? "Python準備完了" : "Python読込エラー";
      el.classList.toggle("ready", ready);
    }
    const msg = document.querySelector("#validation-message");
    if (msg && !ready && message) {
      msg.className = "validation-message error";
      msg.textContent = message;
    }
  }
}

async function initializePython() {
  try {
    if (location.protocol === "file:") {
      throw new Error("HTMLファイルを直接開いています。GitHub Pages または python -m http.server 8000 経由で開いてください。");
    }
    if (typeof loadPyodide !== "function") {
      throw new Error("Pyodide本体を読み込めませんでした。通信環境やブラウザ拡張機能を確認して再読み込みしてください。");
    }

    reportStatus("Pyodide読込中 (1/4)");
    pyodideInstance = await loadPyodide({ indexURL: PYODIDE_INDEX_URL });

    reportStatus("micropip準備中 (2/4)");
    await pyodideInstance.loadPackage("micropip");

    reportStatus("mahjong導入中 (3/4)");
    const micropip = pyodideInstance.pyimport("micropip");
    try {
      await micropip.install("mahjong==2.3.0");
    } finally {
      micropip.destroy();
    }

    reportStatus("計算スクリプト読込中 (4/4)");
    const response = await fetch("./python/hand_validator.py");
    if (!response.ok) {
      throw new Error(`Pythonファイルを読み込めませんでした（HTTP ${response.status}）。`);
    }
    const source = await response.text();
    pyodideInstance.runPython(source);

    reportReady(true);
  } catch (error) {
    console.error("Python initialization failed:", error);
    reportReady(false, `Python / 麻雀ライブラリの初期化に失敗しました: ${error.message}`);
  }
}

async function calculateHandValueWithPython(payload) {
  if (!pyodideInstance) throw new Error("Pythonが初期化されていません。");
  pyodideInstance.globals.set("input_json", JSON.stringify(payload));
  const result = pyodideInstance.runPython("calculate_hand_value(json.loads(input_json))");
  try {
    return result.toJs({ dict_converter: Object.fromEntries });
  } finally {
    if (typeof result.destroy === "function") result.destroy();
  }
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", initializePython);
} else {
  initializePython();
}
