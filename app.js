(() => {
  "use strict";

  const STORAGE_KEY = "cueDeckAudio_v11";
  const MEDIA_CACHE = "game-deck-media-v2";
  const MEDIA_VERSION = "v2";
  const BAR_COUNT = 88;

  // State
  let tracks = [];
  let playMode = "Ads"; // "Ads" | "Serials" | "Cartoons" | "Merged"
  let currentTrackId = null;
  let phase = "READY"; // READY | PLAYING_TO_CUE | STOPPED_AT_CUE | RESUMED | PAUSED_AFTER_CUE | ENDED
  let cueTriggered = false;
  let blindMode = false;
  let isRevealed = true;
  let currentTime = 0;
  let knownDuration = 60;
  let tickTimer = null;
  let loadSeq = 0;
  let pendingPlay = false;
  let pendingSeek = null;
  let isDraggingPlayhead = false;
  let isDraggingStart = false;
  let isDraggingCue = false;
  let programmaticPauseUntil = 0;
  let programmaticPlayUntil = 0;
  let programmaticSeekUntil = 0;

  // Low-bandwidth & Offline Cache State
  let activeStreamUncached = false;
  let activeRetryTimer = null;
  let cachedTrackIds = new Set();
  let bgFailedIds = new Set();
  let bgCacheRunning = false;
  let bgCacheAbort = null;
  let bgResumeTimer = null;
  let bgPausedUntil = 0;

  // Dual-Deck Crossfade State
  let activeDeckIdx = 0;
  const deckBlobUrls = [null, null];
  const deckLevels = [1, 1];
  const deckFadeRafs = [null, null];
  const deckPauseFadeActive = [false, false];
  let audioCtx = null;
  const deckGains = [null, null];
  let webAudioWired = false;
  let webAudioFailed = false;
  let activeFadeInMs = 0;

  // DOM refs
  const el = {
    deckView: document.getElementById("deck-view"),
    stageGrid: document.querySelector(".stage-grid"),
    waveformSection: document.querySelector(".waveform-section"),
    setlistView: document.getElementById("setlist-view"),
    brandBtn: document.getElementById("brand-btn"),
    toggleSetlistBtn: document.getElementById("toggle-setlist-btn"),
    clockIcon: document.getElementById("clock-icon"),
    clockTime: document.getElementById("clock-time"),
    offlineCacheBtn: document.getElementById("offline-cache-btn"),

    countAds: document.getElementById("count-ads"),
    countSerials: document.getElementById("count-serials"),
    countCartoons: document.getElementById("count-cartoons"),
    countMerged: document.getElementById("count-merged"),
    filterCountAds: document.getElementById("filter-count-ads"),
    filterCountSerials: document.getElementById("filter-count-serials"),
    filterCountCartoons: document.getElementById("filter-count-cartoons"),
    filterCountMerged: document.getElementById("filter-count-merged"),

    liveDot: document.getElementById("live-dot"),
    deckStateBadge: document.getElementById("deck-state-badge"),
    trackCatBadge: document.getElementById("track-cat-badge"),
    roundCounter: document.getElementById("round-counter"),
    trackTitle: document.getElementById("track-title"),
    trackSubtitle: document.getElementById("track-subtitle"),
    cueAlertBanner: document.getElementById("cue-alert-banner"),
    cueAlertText: document.getElementById("cue-alert-text"),

    upNextMini: document.getElementById("up-next-mini"),
    blindToggleBtn: document.getElementById("blind-toggle-btn"),
    trackCover: document.getElementById("track-cover"),
    eqOverlay: document.getElementById("eq-overlay"),
    audioPlayer: document.getElementById("audio-player"),
    preloadPlayer: document.getElementById("preload-player"),
    blindMask: document.getElementById("blind-mask"),
    revealBtnOverlay: document.getElementById("reveal-btn-overlay"),

    hintStartTime: document.getElementById("hint-start-time"),
    hintStopTime: document.getElementById("hint-stop-time"),
    nudgeBackBtn: document.getElementById("nudge-back-btn"),
    nudgeFwdBtn: document.getElementById("nudge-fwd-btn"),
    waveformTrack: document.getElementById("waveform-track"),
    waveformBars: document.getElementById("waveform-bars"),
    startMarker: document.getElementById("start-marker"),
    startMarkerTag: document.getElementById("start-marker-tag"),
    cueMarker: document.getElementById("cue-marker"),
    cueMarkerTag: document.getElementById("cue-marker-tag"),
    playhead: document.getElementById("playhead"),

    agentStatusText: document.getElementById("agent-status-text"),
    replayClipBtn: document.getElementById("replay-clip-btn"),
    editCueBtn: document.getElementById("edit-cue-btn"),

    inlineCueEditor: document.getElementById("inline-cue-editor"),
    inputStartAt: document.getElementById("input-start-at"),
    inputStopAt: document.getElementById("input-stop-at"),
    startMinusBtn: document.getElementById("start-minus-btn"),
    startPlusBtn: document.getElementById("start-plus-btn"),
    setStartNowBtn: document.getElementById("set-start-now-btn"),
    stopMinusBtn: document.getElementById("stop-minus-btn"),
    stopPlusBtn: document.getElementById("stop-plus-btn"),
    toggleAutoStopBtn: document.getElementById("toggle-autostop-btn"),
    setStopNowBtn: document.getElementById("set-stop-now-btn"),
    resetTrackCueBtn: document.getElementById("reset-track-cue-btn"),
    saveInlineCueBtn: document.getElementById("save-inline-cue-btn"),
    closeInlineCueBtn: document.getElementById("close-inline-cue-btn"),
    cueEditorFeedback: document.getElementById("cue-editor-feedback"),

    prevCtaBtn: document.getElementById("prev-cta-btn"),
    primaryCtaBtn: document.getElementById("primary-cta-btn"),
    secondaryCtaBtn: document.getElementById("secondary-cta-btn"),

    setlistHeading: document.getElementById("setlist-heading"),
    setlistSubheading: document.getElementById("setlist-subheading"),
    interleaveBtn: document.getElementById("interleave-btn"),
    shuffleBtn: document.getElementById("shuffle-btn"),
    defaultOrderBtn: document.getElementById("default-order-btn"),
    selectAllBtn: document.getElementById("select-all-btn"),
    setlistRows: document.getElementById("setlist-rows"),
    backToDeckBtn: document.getElementById("back-to-deck-btn"),
    resetCuesBtn: document.getElementById("reset-cues-btn")
  };

  // Helpers
  function formatTime(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r.toString().padStart(2, "0")}`;
  }

  function parseTimestamp(str) {
    if (typeof str === "number" && !Number.isNaN(str)) return Math.max(0, str);
    const clean = String(str || "").trim();
    if (!clean) return NaN;
    if (/^\d+(\.\d+)?$/.test(clean)) return Math.max(0, parseFloat(clean));
    const parts = clean.split(":").map((p) => Number(p.trim()));
    if (parts.some((n) => Number.isNaN(n) || n < 0)) return NaN;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return NaN;
  }

  function encodeAssetPath(pathStr) {
    return String(pathStr || "")
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
  }

  function mediaUrl(pathStr) {
    const encoded = encodeAssetPath(pathStr);
    if (!encoded) return "";
    return `${encoded}${encoded.includes("?") ? "&" : "?"}v=${MEDIA_VERSION}`;
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function generateWaveformHeights(trackId) {
    let seed = hashString(trackId);
    const heights = [];
    for (let i = 0; i < BAR_COUNT; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const rand = (seed & 0xffff) / 0xffff;
      const norm = i / (BAR_COUNT - 1);
      const envelope =
        norm < 0.08
          ? 0.35 + norm * 6
          : norm > 0.78
          ? Math.max(0.14, 1 - (norm - 0.78) * 3.8)
          : 0.72 + Math.sin(norm * Math.PI * 3) * 0.2;
      const pct = Math.round(Math.max(14, Math.min(96, (0.28 + rand * 0.72) * envelope * 100)));
      heights.push(pct);
    }
    return heights;
  }

  function sanitizeTrackCues(t, dur) {
    const maxDur = Math.max(5, Math.floor(dur || t.duration || 60));
    t.startAt = Math.max(0, Math.min(maxDur - 1, Number(t.startAt) || 0));
    if (t.stopAt <= t.startAt) {
      t.stopAt = Math.min(maxDur, t.startAt + 10);
    }
    t.stopAt = Math.max(1, Math.min(maxDur, Number(t.stopAt) || 15));
  }

  // Persistence
  function loadState() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {
      saved = {};
    }

    const baseMap = new Map(window.DEFAULT_TRACKS.map((t) => [t.id, t]));
    const savedTracks = saved.tracks || {};
    const savedOrder = Array.isArray(saved.order) ? saved.order : [];

    const orderedIds = [];
    savedOrder.forEach((id) => {
      if (baseMap.has(id) && !orderedIds.includes(id)) orderedIds.push(id);
    });
    window.DEFAULT_TRACKS.forEach((t) => {
      if (!orderedIds.includes(t.id)) orderedIds.push(t.id);
    });

    tracks = orderedIds.map((id) => {
      const base = baseMap.get(id);
      const ov = savedTracks[id] || {};
      const item = {
        ...base,
        startAt: typeof ov.startAt === "number" && !Number.isNaN(ov.startAt) ? ov.startAt : base.startAt,
        stopAt: typeof ov.stopAt === "number" && !Number.isNaN(ov.stopAt) ? ov.stopAt : base.stopAt,
        autoStop: typeof ov.autoStop === "boolean" ? ov.autoStop : true,
        included: typeof ov.included === "boolean" ? ov.included : true,
        status: ov.status || "ready"
      };
      sanitizeTrackCues(item, item.duration);
      return item;
    });

    const validModes = ["Ads", "Serials", "Cartoons", "Merged"];
    playMode = validModes.includes(saved.playMode) ? saved.playMode : "Ads";
    blindMode = Boolean(saved.blindMode);
    currentTrackId = saved.currentTrackId || null;
  }

  function saveState() {
    const map = {};
    tracks.forEach((t) => {
      map[t.id] = {
        startAt: t.startAt,
        stopAt: t.stopAt,
        autoStop: t.autoStop,
        included: t.included,
        status: t.status
      };
    });
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          order: tracks.map((t) => t.id),
          tracks: map,
          playMode,
          blindMode,
          currentTrackId
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  // Queue / Category Filtering
  function getCategoryPool() {
    if (playMode === "Ads") return tracks.filter((t) => t.category === "Ads");
    if (playMode === "Serials") return tracks.filter((t) => t.category === "Serials");
    if (playMode === "Cartoons") return tracks.filter((t) => t.category === "Cartoons");
    return tracks;
  }

  function getQueueTracks() {
    const pool = getCategoryPool();
    const active = pool.filter((t) => t.included);
    return active.length > 0 ? active : pool;
  }

  function getCurrentTrack() {
    const list = getQueueTracks();
    return list.find((t) => t.id === currentTrackId) || list[0] || tracks[0];
  }

  function getAdjacentTracks() {
    const list = getQueueTracks();
    const idx = list.findIndex((t) => t.id === currentTrackId);
    if (idx === -1 || list.length <= 1) return { prev: null, next: null, idx: 0, total: list.length };
    const prev = list[(idx - 1 + list.length) % list.length];
    const next = list[(idx + 1) % list.length];
    return { prev, next, idx, total: list.length };
  }

  function updateCategoryCounts() {
    const adsCount = tracks.filter((t) => t.category === "Ads" && t.included).length;
    const serialsCount = tracks.filter((t) => t.category === "Serials" && t.included).length;
    const cartoonsCount = tracks.filter((t) => t.category === "Cartoons" && t.included).length;
    const mergedCount = tracks.filter((t) => t.included).length;

    el.countAds.textContent = `(${adsCount})`;
    el.countSerials.textContent = `(${serialsCount})`;
    el.countCartoons.textContent = `(${cartoonsCount})`;
    el.countMerged.textContent = `(${mergedCount})`;

    el.filterCountAds.textContent = `(${adsCount})`;
    el.filterCountSerials.textContent = `(${serialsCount})`;
    el.filterCountCartoons.textContent = `(${cartoonsCount})`;
    el.filterCountMerged.textContent = `(${mergedCount})`;

    document.querySelectorAll(".cat-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === playMode);
    });
    document.querySelectorAll(".filter-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === playMode);
    });
  }

  function setPlayMode(mode) {
    playMode = mode;
    updateCategoryCounts();
    const list = getQueueTracks();
    if (!list.some((t) => t.id === currentTrackId) && list[0]) {
      loadTrack(list[0].id, false);
    } else {
      renderTrackInfo();
      renderControls();
      preloadNextTrack();
      saveState();
    }
    if (!el.setlistView.classList.contains("hidden")) {
      renderSetlist();
    }
  }

  const deckEls = [el.audioPlayer, el.preloadPlayer];

  function getActiveAudio() {
    return deckEls[activeDeckIdx];
  }

  function ensureAudioGraph() {
    if (webAudioWired || webAudioFailed) return;
    if (window.location.protocol === "file:") {
      webAudioFailed = true;
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      webAudioFailed = true;
      return;
    }
    try {
      audioCtx = new Ctx();
      deckEls.forEach((audioEl, idx) => {
        const src = audioCtx.createMediaElementSource(audioEl);
        const gain = audioCtx.createGain();
        gain.gain.value = deckLevels[idx];
        src.connect(gain);
        gain.connect(audioCtx.destination);
        deckGains[idx] = gain;
        audioEl.volume = 1;
      });
      webAudioWired = true;
    } catch {
      webAudioFailed = true;
    }
  }

  function cancelDeckFade(idx) {
    if (deckFadeRafs[idx] !== null) {
      cancelAnimationFrame(deckFadeRafs[idx]);
      deckFadeRafs[idx] = null;
    }
  }

  function setDeckLevel(idx, val) {
    const clamped = Math.max(0, Math.min(1, val));
    deckLevels[idx] = clamped;
    if (webAudioWired && deckGains[idx] && audioCtx) {
      try {
        deckGains[idx].gain.setTargetAtTime(clamped, audioCtx.currentTime, 0.012);
      } catch {
        deckGains[idx].gain.value = clamped;
      }
      deckEls[idx].volume = 1;
    } else {
      deckEls[idx].volume = clamped;
    }
  }

  function rampDeckLevel(idx, fromVal, toVal, durationMs, curve, onDone) {
    cancelDeckFade(idx);
    setDeckLevel(idx, fromVal);
    if (!durationMs || durationMs <= 0) {
      setDeckLevel(idx, toVal);
      if (onDone) onDone();
      return;
    }
    const startTs = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - startTs) / durationMs);
      let nextVal;
      if (curve === "out") {
        nextVal = fromVal * Math.cos(p * Math.PI * 0.5);
      } else if (curve === "in") {
        nextVal = fromVal + (toVal - fromVal) * Math.sin(p * Math.PI * 0.5);
      } else {
        nextVal = fromVal + (toVal - fromVal) * p;
      }
      setDeckLevel(idx, nextVal);
      if (p < 1) {
        deckFadeRafs[idx] = requestAnimationFrame(step);
      } else {
        deckFadeRafs[idx] = null;
        setDeckLevel(idx, toVal);
        if (onDone) onDone();
      }
    };
    deckFadeRafs[idx] = requestAnimationFrame(step);
  }

  function clearDeckListeners(audioEl) {
    if (!audioEl) return;
    audioEl.onloadedmetadata = null;
    audioEl.oncanplay = null;
    audioEl.oncanplaythrough = null;
    audioEl.onwaiting = null;
    audioEl.onplaying = null;
    audioEl.onerror = null;
  }

  function revokeDeckBlobUrl(idx) {
    if (deckBlobUrls[idx]) {
      try {
        URL.revokeObjectURL(deckBlobUrls[idx]);
      } catch {}
      deckBlobUrls[idx] = null;
    }
  }

  function stopDeckImmediate(idx) {
    deckPauseFadeActive[idx] = false;
    cancelDeckFade(idx);
    const a = deckEls[idx];
    clearDeckListeners(a);
    try {
      a.pause();
    } catch {}
    setDeckLevel(idx, 1);
    revokeDeckBlobUrl(idx);
  }

  function fadeOutAndStopDeck(idx, durationMs = 1000) {
    deckPauseFadeActive[idx] = false;
    const a = deckEls[idx];
    clearDeckListeners(a);
    const startLevel = deckLevels[idx] > 0.02 ? deckLevels[idx] : 1;
    rampDeckLevel(idx, startLevel, 0, durationMs, "out", () => {
      try {
        a.pause();
      } catch {}
      revokeDeckBlobUrl(idx);
      setDeckLevel(idx, 1);
    });
  }

  function triggerSlideAnimation(dir) {
    const targets = [el.stageGrid, el.waveformSection].filter(Boolean);
    const cls = dir === "left" ? "slide-in-left" : dir === "right" ? "slide-in-right" : "";
    if (!cls) return;
    targets.forEach((node) => {
      node.classList.remove("slide-in-left", "slide-in-right");
      void node.offsetWidth;
      node.classList.add(cls);
    });
  }

  // Audio Controls (zero-lag, crash-proof)
  function playActive(softFadeMs = 140) {
    ensureAudioGraph();
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    const deckIdx = activeDeckIdx;
    const audio = deckEls[deckIdx];
    const wasFadingOut = deckPauseFadeActive[deckIdx];
    deckPauseFadeActive[deckIdx] = false;
    programmaticPlayUntil = Date.now() + 250;

    const startRamp = () => {
      if (activeFadeInMs > 0) return;
      const startVol = wasFadingOut ? deckLevels[deckIdx] : 0;
      if (softFadeMs > 0) {
        rampDeckLevel(deckIdx, startVol, 1, wasFadingOut ? 220 : softFadeMs, "in");
      } else {
        cancelDeckFade(deckIdx);
        setDeckLevel(deckIdx, 1);
      }
    };

    if (audio.readyState >= 2) {
      pendingPlay = false;
      startRamp();
      const p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          pendingPlay = false;
        });
      }
    } else {
      if (activeFadeInMs === 0 && softFadeMs > 0) {
        activeFadeInMs = softFadeMs;
      }
      if (!wasFadingOut && activeFadeInMs > 0) {
        setDeckLevel(deckIdx, 0);
      }
      pendingPlay = true;
      audio.play().catch(() => {});
    }
  }

  function pauseActive(fadeMs = 550, snapTimeAfterPause = null) {
    pendingPlay = false;
    activeFadeInMs = 0;
    const deckIdx = activeDeckIdx;
    const audio = deckEls[deckIdx];
    const seqSnapshot = loadSeq;

    if (!fadeMs || fadeMs <= 0 || audio.paused || audio.ended) {
      deckPauseFadeActive[deckIdx] = false;
      cancelDeckFade(deckIdx);
      programmaticPauseUntil = Date.now() + 250;
      try {
        audio.pause();
      } catch {}
      if (snapTimeAfterPause !== null && audio.readyState >= 1) {
        try {
          audio.currentTime = snapTimeAfterPause;
          currentTime = snapTimeAfterPause;
        } catch {}
      }
      setDeckLevel(deckIdx, 1);
      return;
    }

    deckPauseFadeActive[deckIdx] = true;
    const startLevel = deckLevels[deckIdx] > 0.02 ? deckLevels[deckIdx] : 1;
    rampDeckLevel(deckIdx, startLevel, 0, fadeMs, "out", () => {
      if (!deckPauseFadeActive[deckIdx]) return;
      deckPauseFadeActive[deckIdx] = false;
      programmaticPauseUntil = Date.now() + 250;
      try {
        audio.pause();
      } catch {}
      if (seqSnapshot === loadSeq && audio === getActiveAudio()) {
        if (snapTimeAfterPause !== null && audio.readyState >= 1) {
          try {
            audio.currentTime = snapTimeAfterPause;
            currentTime = snapTimeAfterPause;
            renderTimeline();
          } catch {}
        }
      }
      setDeckLevel(deckIdx, 1);
    });
  }

  function seekActive(seconds) {
    const audio = getActiveAudio();
    const clamped = Math.max(0, Math.min(knownDuration || 600, seconds));
    currentTime = clamped;
    programmaticSeekUntil = Date.now() + 300;
    if (audio.readyState >= 1) {
      pendingSeek = null;
      try {
        audio.currentTime = Math.min(clamped, audio.duration || clamped);
      } catch {}
    } else {
      pendingSeek = clamped;
    }
    renderTimeline();
  }

  async function getCachedMediaBlob(url) {
    if (!("caches" in window) || !url) return null;
    try {
      const cache = await caches.open(MEDIA_CACHE);
      const match = await cache.match(url);
      if (!match || !match.ok) return null;
      return await match.blob();
    } catch {
      return null;
    }
  }

  function updateOfflineUI() {
    if (!el.offlineCacheBtn) return;
    const total = tracks.length;
    const saved = cachedTrackIds.size;
    el.offlineCacheBtn.classList.remove("saving", "ready", "offline");

    if (!("caches" in window)) {
      el.offlineCacheBtn.textContent = "STREAMING";
      return;
    }

    if (total > 0 && saved >= total) {
      el.offlineCacheBtn.textContent = `OFFLINE READY ${saved}/${total}`;
      el.offlineCacheBtn.classList.add("ready");
      return;
    }

    if (navigator.onLine === false) {
      el.offlineCacheBtn.textContent = `OFFLINE ${saved}/${total}`;
      el.offlineCacheBtn.classList.add("offline");
      return;
    }

    if (bgCacheRunning) {
      el.offlineCacheBtn.textContent = `SAVING ${saved}/${total}`;
      el.offlineCacheBtn.classList.add("saving");
      return;
    }

    el.offlineCacheBtn.textContent = saved > 0 ? `SAVE OFFLINE ${saved}/${total}` : `SAVE OFFLINE 0/${total}`;
  }

  async function refreshCachedTrackCount() {
    if (!("caches" in window)) {
      updateOfflineUI();
      return;
    }
    try {
      const cache = await caches.open(MEDIA_CACHE);
      const checks = await Promise.all(
        tracks.map(async (t) => {
          const hit = await cache.match(mediaUrl(t.fullAudio));
          return hit ? t.id : null;
        })
      );
      cachedTrackIds = new Set(checks.filter(Boolean));
    } catch {}
    updateOfflineUI();
  }

  function getCachePriorityList() {
    const queue = getQueueTracks();
    const curIdx = queue.findIndex((t) => t.id === currentTrackId);
    const ordered = [];
    const seen = new Set();
    const pushTrack = (t) => {
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        ordered.push(t);
      }
    };

    if (curIdx !== -1) {
      pushTrack(queue[curIdx]);
      if (queue.length > 1) pushTrack(queue[(curIdx + 1) % queue.length]);
      if (queue.length > 2) pushTrack(queue[(curIdx - 1 + queue.length) % queue.length]);
      for (let step = 2; step < queue.length; step++) {
        pushTrack(queue[(curIdx + step) % queue.length]);
      }
    } else {
      queue.forEach(pushTrack);
    }
    tracks.forEach(pushTrack);
    return ordered;
  }

  function pauseBgCacheForActivePlay(ms = 3000) {
    bgPausedUntil = Math.max(bgPausedUntil, Date.now() + ms);
    if (bgCacheAbort && activeStreamUncached) {
      try {
        bgCacheAbort.abort();
      } catch {}
    }
    scheduleBgCache(ms + 150);
  }

  function scheduleBgCache(delayMs = 250) {
    if (bgResumeTimer) clearTimeout(bgResumeTimer);
    bgResumeTimer = setTimeout(() => {
      bgResumeTimer = null;
      runBgCacheLoop(false);
    }, delayMs);
  }

  async function cacheTrackAssets(track, signal) {
    if (!("caches" in window) || !track) return false;
    const cache = await caches.open(MEDIA_CACHE);

    if (track.cover) {
      const cUrl = mediaUrl(track.cover);
      if (!(await cache.match(cUrl))) {
        const cRes = await fetch(cUrl, { signal });
        if (cRes && cRes.ok && cRes.status === 200) {
          await cache.put(cUrl, cRes.clone());
        }
      }
    }

    const aUrl = mediaUrl(track.fullAudio);
    if (!(await cache.match(aUrl))) {
      const aRes = await fetch(aUrl, { signal });
      if (!aRes || !aRes.ok || aRes.status !== 200) return false;
      await cache.put(aUrl, aRes.clone());
    }

    cachedTrackIds.add(track.id);
    bgFailedIds.delete(track.id);
    return true;
  }

  async function runBgCacheLoop(forceRetryFailed = false) {
    if (forceRetryFailed) bgFailedIds.clear();
    if (!("caches" in window) || bgCacheRunning) return;
    if (navigator.onLine === false) {
      updateOfflineUI();
      return;
    }

    const waitMs = bgPausedUntil - Date.now();
    if (waitMs > 0) {
      scheduleBgCache(waitMs + 100);
      return;
    }

    bgCacheRunning = true;
    updateOfflineUI();

    try {
      while (true) {
        if (navigator.onLine === false) break;
        if (Date.now() < bgPausedUntil) break;

        const nextTrack = getCachePriorityList().find(
          (t) => !cachedTrackIds.has(t.id) && !bgFailedIds.has(t.id)
        );
        if (!nextTrack) break;

        // Keep 100% bandwidth for the actively playing track if uncached
        if (
          activeStreamUncached &&
          (pendingPlay || phase === "PLAYING_TO_CUE" || phase === "RESUMED")
        ) {
          bgPausedUntil = Date.now() + 2000;
          break;
        }

        const ctrl = new AbortController();
        bgCacheAbort = ctrl;
        try {
          await cacheTrackAssets(nextTrack, ctrl.signal);
          updateOfflineUI();
        } catch (err) {
          if (err && err.name === "AbortError") {
            break;
          }
          bgFailedIds.add(nextTrack.id);
        } finally {
          if (bgCacheAbort === ctrl) bgCacheAbort = null;
        }
      }
    } finally {
      bgCacheRunning = false;
      updateOfflineUI();
      const remaining = tracks.some((t) => !cachedTrackIds.has(t.id) && !bgFailedIds.has(t.id));
      if (remaining && navigator.onLine !== false && Date.now() < bgPausedUntil) {
        scheduleBgCache(bgPausedUntil - Date.now() + 200);
      }
    }
  }

  function preloadNextTrack() {
    scheduleBgCache(200);
  }

  // Load Track
  function loadTrack(trackId, autoplayClip = false, opts = {}) {
    loadSeq += 1;
    const seq = loadSeq;
    const deckIdx = activeDeckIdx;
    const audio = deckEls[deckIdx];
    const slideDir = opts.slideDir || "";
    activeFadeInMs = autoplayClip && opts.fadeInMs ? opts.fadeInMs : 0;

    if (activeRetryTimer) {
      clearTimeout(activeRetryTimer);
      activeRetryTimer = null;
    }

    const list = getQueueTracks();
    const track = list.find((t) => t.id === trackId) || list[0];
    if (!track) return;

    currentTrackId = track.id;
    phase = autoplayClip ? "PLAYING_TO_CUE" : "READY";
    cueTriggered = false;
    pendingPlay = autoplayClip;
    pendingSeek = track.startAt || 0;
    knownDuration = track.duration || 60;
    currentTime = track.startAt || 0;
    isRevealed = !blindMode;

    el.inputStartAt.value = formatTime(track.startAt);
    el.inputStopAt.value = formatTime(track.stopAt);
    el.cueEditorFeedback.textContent = "";

    buildWaveformBars(track);
    renderTrackInfo();
    renderTimeline();
    renderControls();
    triggerSlideAnimation(slideDir);
    saveState();

    const audioUrl = mediaUrl(track.fullAudio);
    let streamRetries = 0;

    deckPauseFadeActive[deckIdx] = false;
    cancelDeckFade(deckIdx);
    clearDeckListeners(audio);
    if (!opts.fadeInMs) {
      stopDeckImmediate(1 - deckIdx);
    }
    programmaticPauseUntil = Date.now() + 250;
    try {
      audio.pause();
    } catch {}

    if (activeFadeInMs > 0) {
      setDeckLevel(deckIdx, 0);
    } else {
      setDeckLevel(deckIdx, 1);
    }

    const attachAudioListeners = () => {
      audio.onloadedmetadata = () => {
        if (seq !== loadSeq) return;
        if (audio.duration && !Number.isNaN(audio.duration)) {
          knownDuration = audio.duration;
          track.duration = knownDuration;
          sanitizeTrackCues(track, knownDuration);
          el.inputStartAt.value = formatTime(track.startAt);
          el.inputStopAt.value = formatTime(track.stopAt);
        }
        const target = pendingSeek !== null ? pendingSeek : track.startAt || 0;
        pendingSeek = null;
        const clamped = Math.max(0, Math.min(target, Math.max(0, knownDuration - 0.25)));
        programmaticSeekUntil = Date.now() + 300;
        audio.currentTime = clamped;
        currentTime = clamped;
        renderTimeline();
        renderControls();
        if (pendingPlay) {
          pendingPlay = false;
          playActive();
        }
      };

      audio.oncanplay = () => {
        if (seq !== loadSeq) return;
        if (pendingPlay) {
          pendingPlay = false;
          playActive();
        }
      };

      audio.oncanplaythrough = () => {
        if (seq !== loadSeq) return;
        activeStreamUncached = false;
        bgPausedUntil = 0;
        scheduleBgCache(150);
      };

      audio.onwaiting = () => {
        if (seq !== loadSeq) return;
        if (phase === "PLAYING_TO_CUE" || phase === "RESUMED") {
          el.deckStateBadge.textContent = "BUFFERING...";
          el.agentStatusText.textContent = "LOADING ON SLOW CONNECTION...";
          if (activeStreamUncached) pauseBgCacheForActivePlay(4000);
        }
      };

      audio.onplaying = () => {
        if (seq !== loadSeq) return;
        if (activeFadeInMs > 0) {
          const ms = activeFadeInMs;
          activeFadeInMs = 0;
          rampDeckLevel(deckIdx, 0, 1, ms, "in");
        } else if (deckLevels[deckIdx] < 0.99 && deckFadeRafs[deckIdx] === null) {
          setDeckLevel(deckIdx, 1);
        }
        renderControls();
      };

      audio.onerror = () => {
        if (seq !== loadSeq) return;
        if (streamRetries < 3 && navigator.onLine !== false && activeStreamUncached) {
          const delays = [900, 2200, 4500];
          const delay = delays[streamRetries] || 4000;
          streamRetries += 1;
          pendingSeek = Math.max(track.startAt || 0, currentTime);
          pendingPlay = pendingPlay || phase === "PLAYING_TO_CUE" || phase === "RESUMED";
          el.deckStateBadge.textContent = "RETRYING...";
          el.agentStatusText.textContent = `WEAK CONNECTION — RETRYING (${streamRetries}/3)...`;
          activeRetryTimer = setTimeout(() => {
            if (seq !== loadSeq) return;
            audio.src = audioUrl;
            audio.load();
          }, delay);
          return;
        }
        el.deckStateBadge.textContent = "OFFLINE / ERROR";
        el.agentStatusText.textContent = "CONNECTION LOST — TAP PLAY TO RETRY";
      };
    };

    attachAudioListeners();

    (async () => {
      const cachedBlob = await getCachedMediaBlob(audioUrl);
      if (seq !== loadSeq) return;
      revokeDeckBlobUrl(deckIdx);

      if (cachedBlob) {
        activeStreamUncached = false;
        cachedTrackIds.add(track.id);
        deckBlobUrls[deckIdx] = URL.createObjectURL(cachedBlob);
        audio.src = deckBlobUrls[deckIdx];
        audio.load();
        scheduleBgCache(200);
      } else {
        activeStreamUncached = true;
        pauseBgCacheForActivePlay(autoplayClip ? 4500 : 1200);
        audio.src = audioUrl;
        audio.load();
      }
    })();
  }

  function buildWaveformBars(track) {
    const heights = generateWaveformHeights(track.id);
    el.waveformBars.innerHTML = "";
    heights.forEach((h) => {
      const bar = document.createElement("div");
      bar.className = "wave-bar";
      bar.style.height = `${h}%`;
      el.waveformBars.appendChild(bar);
    });
  }

  function renderTrackInfo() {
    const track = getCurrentTrack();
    const { next, idx, total } = getAdjacentTracks();

    updateCategoryCounts();
    el.roundCounter.textContent = `SONG ${idx + 1} OF ${total}`;
    el.trackCatBadge.textContent = track.category.toUpperCase();
    el.trackCatBadge.classList.toggle("serials", track.category === "Serials");
    el.trackCatBadge.classList.toggle("cartoons", track.category === "Cartoons");

    if (track.cover) {
      el.trackCover.src = mediaUrl(track.cover);
    }

    if (blindMode && !isRevealed) {
      el.trackTitle.textContent = `MYSTERY SONG #${idx + 1}`;
      el.trackSubtitle.textContent = `${track.category} · Answer hidden`;
      el.blindMask.classList.remove("hidden");
    } else {
      el.trackTitle.textContent = track.title;
      el.trackSubtitle.textContent = track.artist;
      el.blindMask.classList.add("hidden");
    }

    if (next && total > 1) {
      el.upNextMini.textContent = blindMode && !isRevealed
        ? `NEXT: MYSTERY SONG #${((idx + 1) % total) + 1}`
        : `NEXT: ${next.title}`;
    } else {
      el.upNextMini.textContent = "LAST SONG IN LIST";
    }
  }

  function renderTimeline() {
    const track = getCurrentTrack();
    const dur = Math.max(1, knownDuration || track.duration || 60);
    const playPct = Math.max(0, Math.min(100, (currentTime / dur) * 100));
    const startPct = Math.max(0, Math.min(100, (track.startAt / dur) * 100));
    const cuePct = Math.max(0, Math.min(100, (track.stopAt / dur) * 100));

    el.playhead.style.left = `${playPct}%`;
    el.startMarker.style.left = `${startPct}%`;
    el.startMarkerTag.textContent = `START ${formatTime(track.startAt)}`;
    el.startMarkerTag.classList.toggle("edge-left", startPct <= 14);
    el.startMarkerTag.classList.toggle("edge-right", startPct >= 86);
    el.cueMarker.style.left = `${cuePct}%`;
    el.cueMarker.classList.toggle("disabled", !track.autoStop);
    el.cueMarkerTag.textContent = track.autoStop ? `PAUSE ${formatTime(track.stopAt)}` : "PAUSE OFF";
    el.cueMarkerTag.classList.toggle("edge-left", cuePct <= 14);
    el.cueMarkerTag.classList.toggle("edge-right", cuePct >= 86);
    el.hintStartTime.textContent = formatTime(track.startAt);
    el.hintStopTime.textContent = track.autoStop ? formatTime(track.stopAt) : "OFF";
    el.clockTime.textContent = `${formatTime(currentTime)} / ${formatTime(dur)}`;

    const bars = el.waveformBars.children;
    for (let i = 0; i < bars.length; i++) {
      const barPct = ((i + 0.5) / bars.length) * 100;
      const inClip = barPct >= startPct && (!track.autoStop || barPct <= cuePct);
      bars[i].classList.toggle("played", barPct <= playPct && barPct >= startPct);
      bars[i].classList.toggle("before-cue", inClip && barPct > playPct);
    }
  }

  function renderControls() {
    const track = getCurrentTrack();
    const startStr = formatTime(track.startAt);
    const stopStr = formatTime(track.stopAt);

    el.liveDot.className = "live-dot";
    el.primaryCtaBtn.classList.remove("attention");
    el.cueAlertBanner.classList.add("hidden");
    el.eqOverlay.classList.remove("active");

    if (phase === "READY") {
      el.clockIcon.textContent = "▶";
      el.deckStateBadge.textContent = "READY";
      el.agentStatusText.textContent = track.autoStop
        ? `STARTS AT ${startStr} · AUTO-PAUSES AT ${stopStr}`
        : `STARTS AT ${startStr} · AUTO-PAUSE OFF`;
      el.primaryCtaBtn.textContent = "PLAY";
    } else if (phase === "PLAYING_TO_CUE") {
      el.clockIcon.textContent = "||";
      el.liveDot.classList.add("playing");
      el.eqOverlay.classList.add("active");
      el.deckStateBadge.textContent = "PLAYING";
      el.agentStatusText.textContent = track.autoStop
        ? `PLAYING FROM ${startStr} · PAUSING AT ${stopStr}`
        : "PLAYING WHOLE SONG";
      el.primaryCtaBtn.textContent = "PAUSE";
    } else if (phase === "STOPPED_AT_CUE") {
      el.clockIcon.textContent = "||";
      el.liveDot.classList.add("stopped");
      el.deckStateBadge.textContent = "PAUSED FOR ANSWER";
      el.agentStatusText.textContent = `PAUSED AT ${stopStr} — PRESS CONTINUE AFTER ANSWER`;
      el.cueAlertText.textContent = `PAUSED AT ${stopStr} — ASK FOR THE ANSWER!`;
      el.cueAlertBanner.classList.remove("hidden");
      el.primaryCtaBtn.textContent = blindMode && !isRevealed ? "CONTINUE & SHOW" : "CONTINUE";
      el.primaryCtaBtn.classList.add("attention");
    } else if (phase === "RESUMED") {
      el.clockIcon.textContent = "||";
      el.liveDot.classList.add("playing");
      el.eqOverlay.classList.add("active");
      el.deckStateBadge.textContent = "PLAYING REST";
      el.agentStatusText.textContent = "PLAYING THE REST OF THE SONG";
      el.primaryCtaBtn.textContent = "PAUSE";
    } else if (phase === "PAUSED_AFTER_CUE") {
      el.clockIcon.textContent = "▶";
      el.deckStateBadge.textContent = "PAUSED";
      el.agentStatusText.textContent = "PRESS CONTINUE TO KEEP PLAYING";
      el.primaryCtaBtn.textContent = "CONTINUE";
    } else if (phase === "ENDED") {
      el.clockIcon.textContent = "↺";
      el.deckStateBadge.textContent = "FINISHED";
      el.agentStatusText.textContent = "SONG FINISHED — PRESS NEXT OR RESTART";
      el.primaryCtaBtn.textContent = "PLAY AGAIN";
    }

    el.blindToggleBtn.textContent = blindMode ? "👁 SHOW ANSWER" : "👁 HIDE ANSWER";
    el.blindToggleBtn.classList.toggle("active", blindMode);
    el.toggleAutoStopBtn.textContent = track.autoStop ? "AUTO-PAUSE: ON" : "AUTO-PAUSE: OFF";
    el.toggleAutoStopBtn.classList.toggle("active", track.autoStop);
  }

  // Primary Play / Pause / Continue
  function handlePrimaryCTA() {
    const track = getCurrentTrack();

    if (phase === "READY") {
      if (currentTime < track.startAt) {
        seekActive(track.startAt);
      }
      cueTriggered = !track.autoStop || (currentTime >= track.stopAt && track.stopAt > track.startAt);
      phase = cueTriggered ? "RESUMED" : "PLAYING_TO_CUE";
      if (activeStreamUncached) pauseBgCacheForActivePlay(4500);
      playActive();
    } else if (phase === "PLAYING_TO_CUE") {
      pauseActive();
      phase = "READY";
    } else if (phase === "STOPPED_AT_CUE") {
      if (blindMode && !isRevealed) {
        isRevealed = true;
        renderTrackInfo();
      }
      cueTriggered = true;
      phase = "RESUMED";
      playActive();
    } else if (phase === "RESUMED") {
      pauseActive();
      phase = "PAUSED_AFTER_CUE";
    } else if (phase === "PAUSED_AFTER_CUE") {
      phase = "RESUMED";
      playActive();
    } else if (phase === "ENDED") {
      replayClip();
      return;
    }

    renderControls();
  }

  function replayClip() {
    const track = getCurrentTrack();
    cueTriggered = !track.autoStop;
    phase = cueTriggered ? "RESUMED" : "PLAYING_TO_CUE";
    if (blindMode) isRevealed = false;
    deckPauseFadeActive[activeDeckIdx] = false;
    cancelDeckFade(activeDeckIdx);
    setDeckLevel(activeDeckIdx, 1);
    seekActive(track.startAt);
    playActive(120);
    renderTrackInfo();
    renderControls();
  }

  function switchTrackWithTransition(targetId, slideDir) {
    ensureAudioGraph();
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    const curAudio = getActiveAudio();
    const isPlayingNow =
      phase === "PLAYING_TO_CUE" ||
      phase === "RESUMED" ||
      pendingPlay;

    if (isPlayingNow) {
      const outIdx = activeDeckIdx;
      const inIdx = 1 - activeDeckIdx;
      stopDeckImmediate(inIdx);
      activeDeckIdx = inIdx;
      fadeOutAndStopDeck(outIdx, 1000);
      loadTrack(targetId, true, { slideDir, fadeInMs: 950 });
    } else if (!curAudio.paused && !curAudio.ended) {
      // If a pause fade-down tail was still finishing, move cleanly to the other deck without losing fade-down
      const outIdx = activeDeckIdx;
      const inIdx = 1 - activeDeckIdx;
      stopDeckImmediate(inIdx);
      activeDeckIdx = inIdx;
      fadeOutAndStopDeck(outIdx, 400);
      loadTrack(targetId, false, { slideDir, fadeInMs: 0 });
    } else {
      stopDeckImmediate(1 - activeDeckIdx);
      loadTrack(targetId, false, { slideDir, fadeInMs: 0 });
    }
  }

  function goToPrevTrack() {
    const list = getQueueTracks();
    if (list.length === 0) return;
    const idx = list.findIndex((t) => t.id === currentTrackId);
    const prevIdx = idx === -1 ? 0 : (idx - 1 + list.length) % list.length;
    switchTrackWithTransition(list[prevIdx].id, "right");
  }

  function goToNextTrack() {
    const list = getQueueTracks();
    if (list.length === 0) return;
    const idx = list.findIndex((t) => t.id === currentTrackId);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % list.length;
    switchTrackWithTransition(list[nextIdx].id, "left");
  }

  // Precision Auto-Pause Loop (25ms for tight audio precision)
  function startTickLoop() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(() => {
      const track = getCurrentTrack();
      if (!track || isDraggingPlayhead) return;

      const isPlaying = phase === "PLAYING_TO_CUE" || phase === "RESUMED";
      if (!isPlaying) return;

      const t = getActiveAudio().currentTime || 0;
      currentTime = t;

      if (
        track.autoStop &&
        phase === "PLAYING_TO_CUE" &&
        !cueTriggered &&
        track.stopAt > 0 &&
        t >= track.stopAt
      ) {
        pauseActive(550, track.stopAt);
        currentTime = track.stopAt;
        cueTriggered = true;
        phase = "STOPPED_AT_CUE";
        track.status = "played";
        saveState();
        renderTimeline();
        renderControls();
        return;
      }

      renderTimeline();
    }, 25);
  }

  deckEls.forEach((audioEl) => {
    audioEl.addEventListener("ended", () => {
      if (audioEl !== getActiveAudio()) return;
      phase = "ENDED";
      const track = getCurrentTrack();
      track.status = "played";
      saveState();
      renderControls();
    });
  });

  // Waveform scrubbing & draggable pause marker
  function pointerToSeconds(clientX) {
    const rect = el.waveformTrack.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * Math.max(1, knownDuration || getCurrentTrack().duration || 60);
  }

  el.startMarker.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    isDraggingStart = true;
    el.startMarker.setPointerCapture(e.pointerId);
  });

  el.startMarker.addEventListener("pointermove", (e) => {
    if (!isDraggingStart) return;
    const track = getCurrentTrack();
    const sec = Math.round(pointerToSeconds(e.clientX));
    const maxStart = track.autoStop ? Math.max(0, track.stopAt - 1) : Math.max(0, Math.floor(knownDuration) - 1);
    track.startAt = Math.max(0, Math.min(maxStart, sec));
    el.inputStartAt.value = formatTime(track.startAt);
    if (phase === "READY") {
      currentTime = track.startAt;
    }
    renderTimeline();
    renderControls();
  });

  el.startMarker.addEventListener("pointerup", () => {
    if (!isDraggingStart) return;
    isDraggingStart = false;
    const track = getCurrentTrack();
    if (phase === "READY") seekActive(track.startAt);
    saveState();
    renderTrackInfo();
  });

  el.cueMarker.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    isDraggingCue = true;
    el.cueMarker.setPointerCapture(e.pointerId);
  });

  el.cueMarker.addEventListener("pointermove", (e) => {
    if (!isDraggingCue) return;
    const track = getCurrentTrack();
    const sec = Math.round(pointerToSeconds(e.clientX));
    track.autoStop = true;
    track.stopAt = Math.max(track.startAt + 1, Math.min(Math.floor(knownDuration), sec));
    cueTriggered = currentTime >= track.stopAt;
    if (phase === "STOPPED_AT_CUE" && currentTime < track.stopAt) phase = "READY";
    el.inputStopAt.value = formatTime(track.stopAt);
    renderTimeline();
    renderControls();
  });

  el.cueMarker.addEventListener("pointerup", () => {
    if (!isDraggingCue) return;
    isDraggingCue = false;
    saveState();
    renderTrackInfo();
  });

  el.waveformTrack.addEventListener("pointerdown", (e) => {
    if (e.target.closest("#cue-marker") || e.target.closest("#start-marker")) return;
    isDraggingPlayhead = true;
    el.waveformTrack.setPointerCapture(e.pointerId);
    currentTime = pointerToSeconds(e.clientX);
    renderTimeline();
  });

  el.waveformTrack.addEventListener("pointermove", (e) => {
    if (!isDraggingPlayhead) return;
    currentTime = pointerToSeconds(e.clientX);
    renderTimeline();
  });

  el.waveformTrack.addEventListener("pointerup", (e) => {
    if (!isDraggingPlayhead) return;
    isDraggingPlayhead = false;
    const sec = pointerToSeconds(e.clientX);
    const track = getCurrentTrack();
    cueTriggered = !track.autoStop || sec >= track.stopAt;
    if (phase === "STOPPED_AT_CUE" && sec < track.stopAt) phase = "READY";
    seekActive(sec);
    renderControls();
  });

  // Pause-Time Editor
  function applyInlineCues(showFeedback = true) {
    const track = getCurrentTrack();
    const maxDur = Math.max(2, Math.floor(knownDuration || track.duration || 60));
    const s = parseTimestamp(el.inputStartAt.value);
    const st = parseTimestamp(el.inputStopAt.value);

    if (Number.isNaN(s) || Number.isNaN(st)) {
      el.cueEditorFeedback.textContent = "TYPE TIME LIKE 0:15 OR 15";
      return;
    }

    const clampedStart = Math.max(0, Math.min(maxDur - 1, Math.round(s)));
    const clampedStop = Math.max(1, Math.min(maxDur, Math.round(st)));
    track.startAt = clampedStart;
    track.stopAt = Math.max(clampedStart + 1, clampedStop);
    track.autoStop = true;

    cueTriggered = !track.autoStop || currentTime >= track.stopAt;
    if (phase === "STOPPED_AT_CUE" && currentTime < track.stopAt) phase = "READY";
    if (phase === "READY") {
      seekActive(track.startAt);
    }

    el.inputStartAt.value = formatTime(track.startAt);
    el.inputStopAt.value = formatTime(track.stopAt);
    saveState();
    renderTrackInfo();
    renderTimeline();
    renderControls();

    if (showFeedback) {
      el.cueEditorFeedback.textContent = `SAVED ✓ STARTS AT ${formatTime(track.startAt)} · PAUSES AT ${formatTime(track.stopAt)}`;
    }
  }

  function stepCueField(field, delta) {
    const input = field === "start" ? el.inputStartAt : el.inputStopAt;
    const cur = parseTimestamp(input.value);
    const next = Math.max(0, (Number.isNaN(cur) ? 0 : cur) + delta);
    input.value = formatTime(next);
    applyInlineCues(true);
  }

  // Cross-Category Mixing Tools (3-way round-robin across Ads, Serials, Cartoons)
  function interleaveAllCategories() {
    const buckets = [
      tracks.filter((t) => t.category === "Ads"),
      tracks.filter((t) => t.category === "Serials"),
      tracks.filter((t) => t.category === "Cartoons")
    ];
    const merged = [];
    while (buckets.some((b) => b.length > 0)) {
      buckets.forEach((b) => {
        if (b.length > 0) merged.push(b.shift());
      });
    }
    tracks = merged;
    playMode = "Merged";
    saveState();
    renderSetlist();
    renderTrackInfo();
  }

  function shuffleQueue() {
    for (let i = tracks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
    }
    if (playMode !== "Merged") playMode = "Merged";
    saveState();
    renderSetlist();
    renderTrackInfo();
  }

  function restoreDefaultOrder() {
    const curMap = new Map(tracks.map((t) => [t.id, t]));
    tracks = window.DEFAULT_TRACKS.map((def) => curMap.get(def.id) || { ...def });
    saveState();
    renderSetlist();
    renderTrackInfo();
  }

  // Song List View
  function openSetlist() {
    el.deckView.classList.add("hidden");
    el.setlistView.classList.remove("hidden");
    renderSetlist();
  }

  function closeSetlist() {
    el.setlistView.classList.add("hidden");
    el.deckView.classList.remove("hidden");
  }

  function renderSetlist() {
    updateCategoryCounts();
    const visibleList = getCategoryPool();
    const activeCount = visibleList.filter((t) => t.included).length;

    const titleMap = {
      Ads: "ADS SONGS",
      Serials: "SERIAL SONGS",
      Cartoons: "CARTOON SONGS",
      Merged: "ALL MIXED (ADS + SERIALS + CARTOONS)"
    };
    el.setlistHeading.textContent = titleMap[playMode] || "SONG LIST";
    el.setlistSubheading.textContent = `${activeCount} of ${visibleList.length} songs active · Uncheck to skip, use ↑/↓ to reorder, or edit Start & Pause times.`;

    el.setlistRows.innerHTML = "";
    visibleList.forEach((track, i) => {
      const row = document.createElement("div");
      row.className = `setlist-row ${track.id === currentTrackId ? "active-row" : ""} ${!track.included ? "excluded-row" : ""}`;

      row.innerHTML = `
        <div class="row-num">${i + 1}</div>
        <div class="row-info">
          <div class="row-title-line">
            <span class="row-title">${track.title}</span>
            <span class="cat-badge ${track.category === "Serials" ? "serials" : track.category === "Cartoons" ? "cartoons" : ""}">${track.category.toUpperCase()}</span>
          </div>
          <div class="row-meta">${track.artist} · Full ${formatTime(track.duration)}</div>
        </div>
        <div class="row-mix-controls">
          <label class="row-include-label" title="Include or skip this song">
            <input class="row-include-check" type="checkbox" ${track.included ? "checked" : ""} />
            <span>INCLUDE</span>
          </label>
          <div class="row-order-btns">
            <button class="order-btn up-btn" type="button" title="Move Up">↑</button>
            <button class="order-btn down-btn" type="button" title="Move Down">↓</button>
          </div>
        </div>
        <div class="row-cues">
          <label class="row-cue-box">
            <span>START</span>
            <input class="row-cue-input start-input" type="text" value="${formatTime(track.startAt)}" />
          </label>
          <label class="row-cue-box">
            <span>PAUSE AT</span>
            <input class="row-cue-input stop-input" type="text" value="${formatTime(track.stopAt)}" />
          </label>
        </div>
        <div class="row-actions-col">
          <span class="row-status ${track.status === "played" ? "played" : ""}">${track.status}</span>
          <button class="pill-btn lime-pill-outline load-row-btn" type="button">PLAY THIS</button>
        </div>
      `;

      const check = row.querySelector(".row-include-check");
      check.addEventListener("change", () => {
        track.included = check.checked;
        saveState();
        renderSetlist();
        renderTrackInfo();
      });

      row.querySelector(".up-btn").addEventListener("click", () => {
        const globalIdx = tracks.findIndex((t) => t.id === track.id);
        if (globalIdx > 0) {
          [tracks[globalIdx - 1], tracks[globalIdx]] = [tracks[globalIdx], tracks[globalIdx - 1]];
          saveState();
          renderSetlist();
          renderTrackInfo();
        }
      });

      row.querySelector(".down-btn").addEventListener("click", () => {
        const globalIdx = tracks.findIndex((t) => t.id === track.id);
        if (globalIdx !== -1 && globalIdx < tracks.length - 1) {
          [tracks[globalIdx], tracks[globalIdx + 1]] = [tracks[globalIdx + 1], tracks[globalIdx]];
          saveState();
          renderSetlist();
          renderTrackInfo();
        }
      });

      const startInput = row.querySelector(".start-input");
      const stopInput = row.querySelector(".stop-input");
      const commitRowCues = () => {
        const s = parseTimestamp(startInput.value);
        const st = parseTimestamp(stopInput.value);
        if (!Number.isNaN(s) && s < track.duration) track.startAt = Math.round(s);
        if (!Number.isNaN(st) && st > track.startAt && st <= Math.ceil(track.duration)) track.stopAt = Math.round(st);
        sanitizeTrackCues(track, track.duration);
        startInput.value = formatTime(track.startAt);
        stopInput.value = formatTime(track.stopAt);
        saveState();
        if (track.id === currentTrackId) {
          el.inputStartAt.value = formatTime(track.startAt);
          el.inputStopAt.value = formatTime(track.stopAt);
          if (phase === "READY") seekActive(track.startAt);
          renderTimeline();
          renderControls();
        }
      };
      startInput.addEventListener("change", commitRowCues);
      stopInput.addEventListener("change", commitRowCues);

      row.querySelector(".load-row-btn").addEventListener("click", () => {
        track.included = true;
        closeSetlist();
        loadTrack(track.id, false);
      });

      el.setlistRows.appendChild(row);
    });
  }

  // Event Wiring
  document.querySelectorAll(".cat-tab").forEach((btn) => {
    btn.addEventListener("click", () => setPlayMode(btn.dataset.mode));
  });
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => setPlayMode(btn.dataset.mode));
  });

  el.prevCtaBtn.addEventListener("click", goToPrevTrack);
  el.primaryCtaBtn.addEventListener("click", handlePrimaryCTA);
  el.secondaryCtaBtn.addEventListener("click", goToNextTrack);

  el.nudgeBackBtn.addEventListener("click", () => {
    const target = Math.max(0, currentTime - 5);
    const track = getCurrentTrack();
    cueTriggered = !track.autoStop || target >= track.stopAt;
    if (phase === "STOPPED_AT_CUE" && target < track.stopAt) phase = "READY";
    seekActive(target);
    renderControls();
  });

  el.nudgeFwdBtn.addEventListener("click", () => {
    const target = Math.min(knownDuration, currentTime + 5);
    const track = getCurrentTrack();
    cueTriggered = !track.autoStop || target >= track.stopAt;
    seekActive(target);
    renderControls();
  });

  el.replayClipBtn.addEventListener("click", replayClip);

  el.blindToggleBtn.addEventListener("click", () => {
    blindMode = !blindMode;
    isRevealed = !blindMode;
    saveState();
    renderTrackInfo();
    renderControls();
  });

  el.revealBtnOverlay.addEventListener("click", () => {
    isRevealed = true;
    renderTrackInfo();
    renderControls();
  });

  // Pause-time editor events
  el.editCueBtn.addEventListener("click", () => {
    el.inlineCueEditor.classList.toggle("hidden");
  });
  el.closeInlineCueBtn.addEventListener("click", () => {
    el.inlineCueEditor.classList.add("hidden");
  });
  el.startMinusBtn.addEventListener("click", () => stepCueField("start", -1));
  el.startPlusBtn.addEventListener("click", () => stepCueField("start", 1));
  el.setStartNowBtn.addEventListener("click", () => {
    el.inputStartAt.value = formatTime(Math.max(0, Math.round(currentTime)));
    applyInlineCues(true);
  });
  el.stopMinusBtn.addEventListener("click", () => stepCueField("stop", -1));
  el.stopPlusBtn.addEventListener("click", () => stepCueField("stop", 1));
  el.setStopNowBtn.addEventListener("click", () => {
    el.inputStopAt.value = formatTime(Math.max(1, Math.round(currentTime)));
    applyInlineCues(true);
  });
  el.toggleAutoStopBtn.addEventListener("click", () => {
    const track = getCurrentTrack();
    track.autoStop = !track.autoStop;
    cueTriggered = !track.autoStop || currentTime >= track.stopAt;
    saveState();
    renderTimeline();
    renderControls();
    el.cueEditorFeedback.textContent = track.autoStop
      ? `AUTO-PAUSE ON AT ${formatTime(track.stopAt)}`
      : "AUTO-PAUSE OFF FOR THIS SONG";
  });
  el.resetTrackCueBtn.addEventListener("click", () => {
    const track = getCurrentTrack();
    const def = window.DEFAULT_TRACKS.find((d) => d.id === track.id);
    if (!def) return;
    track.startAt = def.startAt;
    track.stopAt = def.stopAt;
    track.autoStop = true;
    track.status = "ready";
    el.inputStartAt.value = formatTime(track.startAt);
    el.inputStopAt.value = formatTime(track.stopAt);
    cueTriggered = false;
    phase = "READY";
    pauseActive(0);
    seekActive(track.startAt);
    saveState();
    renderTrackInfo();
    renderTimeline();
    renderControls();
    el.agentStatusText.textContent = `RESET TO INITIAL (${formatTime(track.startAt)} → ${formatTime(track.stopAt)})`;
    el.cueEditorFeedback.textContent = `RESET ✓ BACK TO INITIAL (${formatTime(track.startAt)} → ${formatTime(track.stopAt)})`;
  });
  el.saveInlineCueBtn.addEventListener("click", () => applyInlineCues(true));
  el.inputStartAt.addEventListener("keydown", (e) => {
    if (e.key === "Enter") applyInlineCues(true);
  });
  el.inputStopAt.addEventListener("keydown", (e) => {
    if (e.key === "Enter") applyInlineCues(true);
  });

  // Song List & Mixer Events
  el.toggleSetlistBtn.addEventListener("click", () => {
    if (el.setlistView.classList.contains("hidden")) openSetlist();
    else closeSetlist();
  });
  el.brandBtn.addEventListener("click", closeSetlist);
  el.backToDeckBtn.addEventListener("click", closeSetlist);

  el.interleaveBtn.addEventListener("click", interleaveAllCategories);
  el.shuffleBtn.addEventListener("click", shuffleQueue);
  el.defaultOrderBtn.addEventListener("click", restoreDefaultOrder);
  el.selectAllBtn.addEventListener("click", () => {
    tracks.forEach((t) => { t.included = true; });
    saveState();
    renderSetlist();
    renderTrackInfo();
  });

  el.resetCuesBtn.addEventListener("click", () => {
    tracks = window.DEFAULT_TRACKS.map((def) => ({
      ...def,
      autoStop: true,
      included: true,
      status: "ready"
    }));
    saveState();
    renderSetlist();
    loadTrack(currentTrackId, false);
  });

  // Keyboard Shortcuts
  document.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (e.code === "Space") {
      e.preventDefault();
      handlePrimaryCTA();
    } else if (k === "p" || e.key === "[") {
      goToPrevTrack();
    } else if (k === "n" || e.key === "]") {
      goToNextTrack();
    } else if (k === "r") {
      replayClip();
    } else if (k === "b") {
      el.blindToggleBtn.click();
    } else if (k === "v") {
      isRevealed = !isRevealed;
      renderTrackInfo();
      renderControls();
    } else if (k === "e") {
      el.inlineCueEditor.classList.toggle("hidden");
    } else if (k === "s") {
      el.toggleSetlistBtn.click();
    } else if (e.key === "ArrowRight") {
      el.nudgeFwdBtn.click();
    } else if (e.key === "ArrowLeft") {
      el.nudgeBackBtn.click();
    }
  });

  if (el.offlineCacheBtn) {
    el.offlineCacheBtn.addEventListener("click", () => {
      bgPausedUntil = 0;
      runBgCacheLoop(true);
    });
  }

  window.addEventListener("online", () => {
    updateOfflineUI();
    bgPausedUntil = 0;
    runBgCacheLoop(true);
    if (getActiveAudio().error && currentTrackId) {
      loadTrack(currentTrackId, pendingPlay || phase === "PLAYING_TO_CUE" || phase === "RESUMED");
    }
  });

  window.addEventListener("offline", () => {
    if (bgCacheAbort) {
      try {
        bgCacheAbort.abort();
      } catch {}
    }
    updateOfflineUI();
  });

  // Init
  loadState();
  updateCategoryCounts();
  loadTrack(currentTrackId, false);
  startTickLoop();
  refreshCachedTrackCount().then(() => {
    scheduleBgCache(800);
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }
})();
