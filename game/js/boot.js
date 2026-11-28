/*
 * Boot / shell for the self-hosted build.
 *  - fixed 960x600 stage, integer-friendly scaling to any viewport
 *  - loading progress, error surface, fullscreen toggle
 *  - exposes window.__UNITY_READY__ and the "dsh:unity-ready" event
 *    (used by the deterministic capture harness)
 */
(function () {
  "use strict";

  var BUILD = "Build/";
  var FILES = {
    loader: BUILD + "66c3c6a58cc64ef6a2c69c8c4c8fcd65.loader.js",
    data: BUILD + "81538ec33d7f7011d64f5e305888f7a9.data",
    framework: BUILD + "3d41b0c2c07432d60a3a995a064cacec.framework.js",
    code: BUILD + "e6aff2532ab869c99db8c6bf5e66fa02.wasm",
  };

  var stage = document.getElementById("stage");
  var canvas = document.getElementById("unity-canvas");
  var loader = document.getElementById("loader");
  var progress = document.getElementById("progress");
  var status = document.getElementById("status");
  var fatal = document.getElementById("fatal");
  var fatalMsg = document.getElementById("fatal-msg");
  var ui = document.getElementById("ui");
  var fullscreenBtn = document.getElementById("btn-fullscreen");

  // --- stage scaling -------------------------------------------------------
  function fit() {
    var scale = Math.min(window.innerWidth / 960, window.innerHeight / 600);
    // Size the stage itself (no CSS transform): Unity then renders at exactly
    // the displayed resolution, so the canvas stays pixel-crisp and the
    // 960x600 verification viewport maps 1:1 to the framebuffer.
    stage.style.width = Math.round(960 * scale) + "px";
    stage.style.height = Math.round(600 * scale) + "px";
  }
  window.addEventListener("resize", fit);
  window.addEventListener("orientationchange", fit);
  fit();

  // --- loading ui ----------------------------------------------------------
  function setProgress(value, label) {
    var pct = Math.max(0, Math.min(1, value));
    progress.style.width = (pct * 100).toFixed(1) + "%";
    if (label) status.textContent = label;
  }

  function hideLoader() {
    loader.classList.add("gone");
    setTimeout(function () { loader.remove(); }, 500);
  }

  function fail(error) {
    var message = error && error.stack ? error.stack : String(error);
    loader.classList.add("gone");
    fatal.hidden = false;
    fatalMsg.textContent = message;
    console.error(error);
    window.__BOOT_ERROR__ = String(error);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement("script");
      el.src = src;
      el.onload = function () { resolve(); };
      el.onerror = function () { reject(new Error("脚本加载失败: " + src)); };
      document.head.appendChild(el);
    });
  }

  // --- in-game chrome ------------------------------------------------------
  var hideTimer = null;
  function pokeUi() {
    ui.classList.add("show");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { ui.classList.remove("show"); }, 2600);
  }
  window.addEventListener("pointermove", pokeUi, { passive: true });
  window.addEventListener("pointerdown", pokeUi, { passive: true });
  pokeUi();

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function toggleFullscreen() {
    var root = document.documentElement;
    if (!isFullscreen()) {
      var request = root.requestFullscreen || root.webkitRequestFullscreen;
      if (request) request.call(root).catch(function () {});
    } else {
      var exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document).catch(function () {});
    }
  }

  fullscreenBtn.addEventListener("click", toggleFullscreen);
  document.addEventListener("fullscreenchange", function () {
    setTimeout(fit, 60);
    fullscreenBtn.textContent = isFullscreen() ? "⤡" : "⛶";
  });
  window.addEventListener("keydown", function (event) {
    if (event.key === "f" || event.key === "F") toggleFullscreen();
  });

  // --- boot ----------------------------------------------------------------
  setProgress(0.02, "正在加载引擎…");

  loadScript(FILES.loader)
    .then(function () {
      if (typeof createUnityInstance !== "function") {
        throw new Error("Unity loader 未提供 createUnityInstance");
      }
      var config = {
        dataUrl: FILES.data,
        frameworkUrl: FILES.framework,
        codeUrl: FILES.code,
        streamingAssetsUrl: "StreamingAssets",
        companyName: "koro.games",
        productName: "Country Balls World War",
        productVersion: "0.4.25",
        showBanner: function (message, type) {
          if (type === "error") console.error("[unity]", message);
          else console.warn("[unity]", message);
        },
      };
      return createUnityInstance(canvas, config, function (value) {
        var pct = Number(value);
        if (!isFinite(pct)) return;
        setProgress(pct, "正在加载资源… " + Math.round(pct * 100) + "%");
      });
    })
    .then(function (instance) {
      window.unityInstance = instance;
      window.unityGame = instance;
      window.__UNITY_READY__ = true;
      setProgress(1, "准备就绪");
      hideLoader();
      window.dispatchEvent(new Event("dsh:unity-ready"));
      console.info("[boot] Unity build ready");
    })
    .catch(fail);

  // --- resilience ----------------------------------------------------------
  canvas.addEventListener("webglcontextlost", function (event) {
    event.preventDefault();
    status.textContent = "图形上下文丢失，正在等待恢复…";
  });
  canvas.addEventListener("webglcontextrestored", function () {
    console.info("[boot] WebGL context restored");
  });

  window.__GAME__ = {
    version: "0.4.25",
    files: FILES,
    fit: fit,
    toggleFullscreen: toggleFullscreen,
  };
})();
