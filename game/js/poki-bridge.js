/*
 * Poki SDK / Unity bridge — offline implementation.
 *
 * The shipped Unity build talks to the Poki wrapper through a small message
 * contract:
 *   JS -> Unity : "ready", "adblock", "commercialBreakCompleted",
 *                 "rewardedBreakCompleted", "shareableURLResolved",
 *                 "shareableURLRejected"
 *   Unity -> JS : initPokiBridge(goName), commercialBreak(), rewardedBreak(),
 *                 shareableURL(payload)   (via [DllImport("__Internal")])
 *
 * This file implements that contract locally: no network, no ads, no tracking.
 * It is everything the game needs to boot and play exactly as it does on the
 * original host.
 */
(function () {
  "use strict";

  var noop = function () {};
  var resolved = function (value) { return Promise.resolve(value); };

  function language() {
    var lang = (navigator.languages && navigator.languages[0]) || navigator.language || "en";
    return String(lang).slice(0, 2).toLowerCase();
  }

  function deviceCategory() {
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    var small = Math.min(window.screen.width, window.screen.height) < 700;
    return coarse || small ? "mobile" : "desktop";
  }

  // --- PokiSDK surface -----------------------------------------------------
  // The build calls these directly from the wasm jslib. All of them are
  // synchronous-safe and never reject, so gameplay never waits on an ad.
  var PokiSDK = {
    init: function () { return resolved(); },
    gameLoadingStart: noop,
    gameLoadingProgress: noop,
    gameLoadingFinished: noop,
    gameplayStart: noop,
    gameplayStop: noop,
    commercialBreak: function () { return resolved(); },
    rewardedBreak: function () { return resolved(false); },
    happyTime: noop,
    isAdBlocked: function () { return false; },
    logError: function (error) { console.warn("[PokiSDK]", error); },
    getLanguage: language,
    getURLParam: function (key) {
      try { return new URLSearchParams(location.search).get(key) || ""; }
      catch (e) { return ""; }
    },
    getDeviceInfo: function () { return { category: deviceCategory() }; },
    shareableURL: function () { return resolved(location.href); },
    measure: noop,
    customEvent: noop,
    displayAd: noop,
    destroyAd: noop,
  };

  window.PokiSDK = window.PokiSDK || PokiSDK;
  window.pokiReady = true;
  window.pokiAdBlock = false;

  // --- Unity <-> JS bridge -------------------------------------------------
  var goName = null;
  var readySent = false;

  function send(method) {
    var game = window.unityGame || window.unityInstance;
    if (!game || !goName) return false;
    var args = Array.prototype.slice.call(arguments, 1).map(String);
    try {
      game.SendMessage.apply(game, [goName, method].concat(args));
      return true;
    } catch (error) {
      console.warn("[poki-bridge] SendMessage failed:", method, error);
      return false;
    }
  }

  function flushReady() {
    if (readySent) return;
    if (send("ready")) readySent = true;
  }

  window.initPokiBridge = function (name) {
    goName = name;
    // The engine may call this before createUnityInstance resolves; retry on a
    // timer and on the ready event rather than blocking the boot.
    flushReady();
    if (!readySent) {
      var tries = 0;
      var timer = setInterval(function () {
        flushReady();
        if (readySent || ++tries > 600) clearInterval(timer);
      }, 50);
    }
  };

  window.commercialBreak = function () {
    Promise.resolve(window.PokiSDK.commercialBreak()).then(
      function () { send("commercialBreakCompleted"); },
      function () { send("commercialBreakCompleted"); }
    );
  };

  window.rewardedBreak = function () {
    Promise.resolve(window.PokiSDK.rewardedBreak()).then(
      function (ok) { send("rewardedBreakCompleted", ok ? "true" : "false"); },
      function () { send("rewardedBreakCompleted", "false"); }
    );
  };

  window.shareableURL = function (payload) {
    Promise.resolve(window.PokiSDK.shareableURL(payload)).then(
      function (url) { send("shareableURLResolved", url || location.href); },
      function () { send("shareableURLRejected"); }
    );
  };

  window.addEventListener("dsh:unity-ready", flushReady);

  // Some builds query the wrapper directly.
  window.PokiBridge = window.PokiBridge || {
    isReady: function () { return readySent; },
  };
})();
