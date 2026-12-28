/**
 * JANAKA VIDEO - MAIN APPLICATION SCRIPT
 * Offline-first, accessible, secure, and ad-free programming video platform.
 */

const STORAGE_KEYS = {
  HISTORY: "video_history",
  LIKED: "liked_videos",
  WATCH_LATER: "watch_later_videos",
  COMPLETED: "completed_videos",
  NOTES: "video_notes_map",
  THEME: "janaka_theme",
  API_URL: "janaka_api_base_url",
  AUTH_TOKEN: "auth_token",
  AUTH_USER: "auth_user",
};

const LOCAL_VIDEO_DB = "janaka-local-videos";
const LOCAL_VIDEO_STORE = "videos";

const ALLOWED_EMBED_PREFIXES = [
  "https://www.youtube-nocookie.com/embed/",
  "https://www.youtube.com/embed/",
];

const youtubeAPI = new YouTubeAPI();

let selectedLocalVideo = null;
let currentPreviewBlobUrl = null;
const localBlobUrls = new Set();
let bookLibraryInitialized = false;
let currentWatchVideo = null;
let currentRecFilter = "all";
let shareResetTimer = null;
let lastNonWatchView = "home";

// --- MEDIA CLEANUP (FIX: STOP AUDIO WHEN LEAVING WATCH PAGE) ---

function stopAllMedia() {
  const player = document.getElementById("watch-iframe");
  if (player) {
    if (player.tagName === "IFRAME") {
      // Setting about:blank immediately stops YouTube audio without reloading index.html inside iframe
      player.src = "about:blank";
    } else if (player.tagName === "VIDEO") {
      try {
        player.pause();
        player.currentTime = 0;
        player.removeAttribute("src");
        player.load();
      } catch {
        // ignore media reset errors
      }
    }
  }
  document.querySelectorAll("video").forEach((videoEl) => {
    try {
      if (!videoEl.paused) videoEl.pause();
    } catch {
      // ignore
    }
  });
  currentWatchVideo = null;
}

// --- STORAGE & SAFETY HELPERS ---

function getStoredValue(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (error) {
    console.warn(`Invalid stored data for ${key}; resetting.`, error);
    localStorage.removeItem(key);
    return fallback;
  }
}

function getStoredArray(key) {
  const val = getStoredValue(key, []);
  return Array.isArray(val) ? val : [];
}

function getStoredMap(key) {
  const val = getStoredValue(key, {});
  return val && typeof val === "object" && !Array.isArray(val) ? val : {};
}

function setStoredJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Failed to save ${key}:`, error);
    showToast("Không thể lưu dữ liệu cục bộ (bộ nhớ đầy).", "error");
  }
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (m) => {
    switch (m) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#039;";
      default:
        return m;
    }
  });
}

function sanitizeEmbedUrl(url, fallbackId = "") {
  const raw = String(url || "").trim();
  if (raw.startsWith("blob:")) return raw;
  if (ALLOWED_EMBED_PREFIXES.some((prefix) => raw.startsWith(prefix))) {
    return raw.replace(
      "https://www.youtube.com/embed/",
      "https://www.youtube-nocookie.com/embed/"
    );
  }
  if (fallbackId && /^[a-zA-Z0-9_-]{6,20}$/.test(fallbackId)) {
    return `https://www.youtube-nocookie.com/embed/${fallbackId}`;
  }
  return "";
}

function buildNoCookieEmbed(videoId) {
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return "";
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
}

function getApiBaseUrl() {
  if (typeof window.getJanakaApiBaseUrl === "function") {
    return window.getJanakaApiBaseUrl();
  }
  return (localStorage.getItem(STORAGE_KEYS.API_URL) || "").trim().replace(/\/+$/, "");
}

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("visible"));
  setTimeout(() => {
    toast.classList.remove("visible");
    setTimeout(() => toast.remove(), 220);
  }, 2800);
}

// --- CATALOG EXTRACTION ---

function getCatalogVideos() {
  return [...document.querySelectorAll("#home-video-grid .video-card")]
    .filter((card) => !card.classList.contains("local-video-card"))
    .map((card) => {
      const id = card.dataset.videoId || "";
      const title = card.querySelector(".video-title")?.textContent.trim() || "";
      const meta = card.querySelector(".video-meta")?.textContent.trim() || "Janaka Video";
      const category = card.dataset.category || "";
      const description =
        card.dataset.description || "Khóa học lập trình chọn lọc trên Janaka Video.";
      const thumbnail =
        card.querySelector(".facade-thumb img")?.src ||
        `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
      return {
        id,
        title,
        meta,
        category,
        description,
        thumbnail,
        embedUrl: buildNoCookieEmbed(id),
      };
    })
    .filter((video) => video.id);
}

function extractVideoFromCard(card) {
  if (!card) return null;
  if (card.classList.contains("local-video-card")) {
    const videoEl = card.querySelector("video");
    return {
      id: card.dataset.localVideoId || "",
      title: card.querySelector(".video-title")?.textContent.trim() || "Video trên thiết bị",
      meta: card.querySelector(".video-meta")?.textContent.trim() || "Video trên thiết bị",
      category: "Offline",
      description: card.dataset.description || "Video lưu cục bộ trên thiết bị của bạn.",
      embedUrl: videoEl?.src || "",
      isLocal: true,
    };
  }
  const id = card.dataset.videoId || "";
  if (!id) return null;
  const catalogMatch = getCatalogVideos().find((item) => item.id === id);
  return {
    id,
    title:
      card.querySelector(".video-title")?.textContent.trim() || catalogMatch?.title || "Video",
    meta:
      card.querySelector(".video-meta")?.textContent.trim() ||
      catalogMatch?.meta ||
      "Janaka Video",
    category: card.dataset.category || catalogMatch?.category || "",
    description:
      card.dataset.description ||
      catalogMatch?.description ||
      "Khóa học lập trình chọn lọc trên Janaka Video.",
    thumbnail:
      card.querySelector("img")?.src ||
      catalogMatch?.thumbnail ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    embedUrl: buildNoCookieEmbed(id),
    isLocal: false,
  };
}

// --- INITIALIZATION ---

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  setupSidebar();
  setupNavigation();
  setupHeaderShortcuts();
  setupSearch();
  setupCategoryFilters();
  setupSettings();
  setupGeminiChat();
  setupVideoActions();
  setupViewHandlers();
  setupWatchPageSupport();
  initCreateVideo();
  loadLocalVideos();
  setupLocalVideoActions();
  initCodingGames();
  initAccount();
  updateHomeProgressStat();
  renderCompletedBadges();
  setupGlobalShortcuts();
});

// --- THEME (LIGHT / WARM DARK MODE) ---

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  const toggleBtn = document.getElementById("themeToggle");
  if (toggleBtn) {
    toggleBtn.querySelector(".material-icons").textContent = isDark
      ? "light_mode"
      : "dark_mode";
    toggleBtn.setAttribute(
      "aria-label",
      isDark ? "Chuyển sang chế độ sáng" : "Chuyển sang chế độ tối"
    );
  }
  const darkCheckbox = document.getElementById("dark-mode-toggle");
  if (darkCheckbox) darkCheckbox.checked = isDark;

  const metaTheme = document.getElementById("theme-color-meta");
  if (metaTheme) metaTheme.setAttribute("content", isDark ? "#171311" : "#fbf3e8");
}

function initTheme() {
  let saved = "";
  try {
    saved = localStorage.getItem(STORAGE_KEYS.THEME) || "";
  } catch {
    saved = "";
  }
  if (!saved && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    saved = "dark";
  }
  applyTheme(saved || "light");

  document.getElementById("themeToggle")?.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, next);
    } catch {
      // ignore storage errors
    }
    applyTheme(next);
  });
}

// --- SIDEBAR & NAVIGATION ---

function setSidebarOpen(isOpen) {
  const sidebar = document.getElementById("sidebar");
  const toggleBtn = document.getElementById("sidebarToggle");
  const backdrop = document.getElementById("sidebar-backdrop");
  if (!sidebar) return;

  sidebar.classList.toggle("active", isOpen);
  document.body.classList.toggle("sidebar-open", isOpen && window.innerWidth >= 1025);
  backdrop?.classList.toggle("active", isOpen && window.innerWidth < 1025);
  toggleBtn?.setAttribute("aria-expanded", String(isOpen));
}

function setupSidebar() {
  const toggleBtn = document.getElementById("sidebarToggle");
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");
  if (!toggleBtn || !sidebar) return;

  toggleBtn.addEventListener("click", () => {
    setSidebarOpen(!sidebar.classList.contains("active"));
  });

  backdrop?.addEventListener("click", () => setSidebarOpen(false));

  window.addEventListener("resize", () => {
    const isOpen = sidebar.classList.contains("active");
    document.body.classList.toggle("sidebar-open", isOpen && window.innerWidth >= 1025);
    backdrop?.classList.toggle("active", isOpen && window.innerWidth < 1025);
  });
}

function navigateToView(viewId, options = {}) {
  const targetView = document.getElementById(`view-${viewId}`);
  if (!targetView) return;

  // Always stop video/audio when leaving the Watch Page or switching views
  if (viewId !== "watch") {
    stopAllMedia();
    lastNonWatchView = viewId;
  }

  // Close open game modal & timers if switching views
  const gameModal = document.getElementById("game-modal");
  if (gameModal && gameModal.style.display === "flex") {
    closeGameModal();
  }

  document.querySelectorAll(".view-section").forEach((view) => {
    view.style.display = "none";
  });
  targetView.style.display = "block";

  document.querySelectorAll(".sidebar-item[data-view]").forEach((item) => {
    item.classList.toggle("active", item.getAttribute("data-view") === viewId);
  });
  document.querySelectorAll(".bottom-nav-item[data-view]").forEach((item) => {
    item.classList.toggle("active", item.getAttribute("data-view") === viewId);
  });

  if (options.pushHistory !== false && window.location.hash !== `#${viewId}`) {
    history.pushState({ view: viewId }, "", `#${viewId}`);
  }

  onViewChange(viewId);

  if (window.innerWidth < 1025) {
    setSidebarOpen(false);
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

function setupNavigation() {
  document.querySelectorAll(".sidebar-item[data-view]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      navigateToView(link.getAttribute("data-view"));
    });
  });

  document.querySelectorAll(".bottom-nav-item[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigateToView(btn.getAttribute("data-view"));
    });
  });

  document.getElementById("logoHomeLink")?.addEventListener("click", (e) => {
    e.preventDefault();
    navigateToView("home");
  });

  // Back button inside Watch Page immediately stops audio and returns
  document.getElementById("watch-back-btn")?.addEventListener("click", () => {
    stopAllMedia();
    navigateToView(lastNonWatchView || "home");
  });

  // Sync browser Back/Forward buttons & stop audio cleanly
  window.addEventListener("popstate", (e) => {
    const hashView = (window.location.hash || "").replace(/^#/, "");
    const viewFromState = e.state?.view;
    if (viewFromState === "watch" && currentWatchVideo) {
      return;
    }
    const target =
      viewFromState && document.getElementById(`view-${viewFromState}`)
        ? viewFromState
        : hashView && document.getElementById(`view-${hashView}`)
        ? hashView
        : "home";
    stopAllMedia();
    navigateToView(target === "watch" ? "home" : target, { pushHistory: false });
  });

  // Support stopping audio on page hide/unload (mobile Safari / tab close)
  window.addEventListener("pagehide", stopAllMedia);

  // Restore initial hash view (never auto-open empty watch view)
  const initialHash = (window.location.hash || "").replace(/^#/, "");
  if (initialHash && initialHash !== "home" && initialHash !== "watch" && document.getElementById(`view-${initialHash}`)) {
    navigateToView(initialHash, { pushHistory: false });
  } else {
    history.replaceState({ view: "home" }, "", window.location.pathname + window.location.search);
  }
}

function setupHeaderShortcuts() {
  document.getElementById("headerCreateBtn")?.addEventListener("click", () => {
    navigateToView("create-video");
  });
  document.getElementById("headerNotifBtn")?.addEventListener("click", () => {
    navigateToView("notifications");
  });
  document.getElementById("headerAccountBtn")?.addEventListener("click", () => {
    navigateToView("account");
  });

  const mobileSearchBtn = document.getElementById("mobileSearchToggle");
  const searchBar = document.getElementById("headerSearchBar");
  const searchInput = document.getElementById("main-search-input");
  mobileSearchBtn?.addEventListener("click", () => {
    const isOpen = searchBar?.classList.toggle("mobile-open");
    mobileSearchBtn.setAttribute("aria-expanded", String(Boolean(isOpen)));
    if (isOpen) searchInput?.focus();
  });
}

function onViewChange(viewId) {
  switch (viewId) {
    case "home":
      updateHomeProgressStat();
      renderCompletedBadges();
      break;
    case "history":
      renderSavedVideos("history-content", STORAGE_KEYS.HISTORY);
      break;
    case "liked":
      renderSavedVideos("liked-content", STORAGE_KEYS.LIKED);
      break;
    case "watchlater":
      renderSavedVideos("watchlater-content", STORAGE_KEYS.WATCH_LATER);
      break;
    case "library":
      initializeBookLibrary();
      break;
    case "explore":
      loadExploreVideos();
      break;
    case "gaming":
      updateGameHeader();
      break;
    case "my-videos":
      loadMyVideos();
      break;
    case "account":
      updateAccountView();
      break;
    case "settings":
      refreshSettingsStatus();
      break;
  }
}

function setupGlobalShortcuts() {
  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || document.activeElement?.isContentEditable;

    if (e.key === "/" && !isTyping) {
      e.preventDefault();
      const searchBar = document.getElementById("headerSearchBar");
      const searchInput = document.getElementById("main-search-input");
      if (window.innerWidth <= 768 && searchBar && !searchBar.classList.contains("mobile-open")) {
        searchBar.classList.add("mobile-open");
        document.getElementById("mobileSearchToggle")?.setAttribute("aria-expanded", "true");
      }
      searchInput?.focus();
    }

    if (e.key === "Escape") {
      const bookModal = document.getElementById("book-modal");
      const gameModal = document.getElementById("game-modal");
      const chatWidget = document.getElementById("gemini-chat-widget");
      const searchBar = document.getElementById("headerSearchBar");
      if (bookModal && bookModal.style.display === "flex") {
        closeBookModal();
      } else if (gameModal && gameModal.style.display === "flex") {
        closeGameModal();
      } else if (chatWidget?.classList.contains("active")) {
        chatWidget.classList.remove("active");
      } else if (searchBar?.classList.contains("mobile-open")) {
        searchBar.classList.remove("mobile-open");
        document.getElementById("mobileSearchToggle")?.setAttribute("aria-expanded", "false");
      } else if (document.getElementById("sidebar")?.classList.contains("active")) {
        setSidebarOpen(false);
      }
    }
  });
}

// --- PROGRESS & COMPLETED BADGES ---

function updateHomeProgressStat() {
  const el = document.getElementById("home-completed-count");
  if (!el) return;
  const catalogIds = new Set(getCatalogVideos().map((v) => v.id));
  const completed = getStoredArray(STORAGE_KEYS.COMPLETED).filter((id) =>
    catalogIds.has(id)
  );
  el.textContent = `${completed.length}/${catalogIds.size}`;
}

function renderCompletedBadges() {
  const completedSet = new Set(getStoredArray(STORAGE_KEYS.COMPLETED));
  document.querySelectorAll("#home-video-grid .video-card").forEach((card) => {
    const id = card.dataset.videoId;
    if (!id) return;
    const thumb = card.querySelector(".facade-thumb");
    if (!thumb) return;
    const existing = thumb.querySelector(".completed-badge");
    if (completedSet.has(id)) {
      if (!existing) {
        const badge = document.createElement("span");
        badge.className = "completed-badge";
        badge.innerHTML = `<span class="material-icons" aria-hidden="true">check_circle</span> Đã học`;
        thumb.appendChild(badge);
      }
    } else {
      existing?.remove();
    }
  });
}

// --- WATCH PAGE SUPPORT ---

function setupWatchPageSupport() {
  // Single delegated click listener for all non-local video cards
  document.addEventListener("click", (e) => {
    const card = e.target.closest(".video-card");
    if (
      !card ||
      card.classList.contains("local-video-card") ||
      e.target.closest(".video-action-btn") ||
      e.target.closest(".remove-saved-btn") ||
      e.target.closest("video")
    ) {
      return;
    }
    e.preventDefault();
    const videoData = extractVideoFromCard(card);
    if (videoData) openWatchPage(videoData);
  });

  // Show More / Show Less description
  const moreBtn = document.querySelector(".btn-more");
  moreBtn?.addEventListener("click", () => {
    const desc = document.getElementById("watch-description");
    if (!desc) return;
    const isExpanded = desc.dataset.expanded === "true";
    desc.dataset.expanded = String(!isExpanded);
    desc.style.webkitLineClamp = isExpanded ? "3" : "unset";
    moreBtn.textContent = isExpanded ? "HIỆN THÊM" : "ẨN BỚT";
  });

  // Like button
  document.getElementById("watch-like-btn")?.addEventListener("click", (e) => {
    if (!currentWatchVideo) return;
    const isNowLiked = toggleSavedVideo(STORAGE_KEYS.LIKED, currentWatchVideo);
    const btn = e.currentTarget;
    btn.setAttribute("aria-pressed", String(isNowLiked));
    btn.querySelector(".material-icons").textContent = isNowLiked
      ? "thumb_up_alt"
      : "thumb_up";
    syncHomeCardActionStates(currentWatchVideo.id);
    showToast(
      isNowLiked ? "Đã thêm vào Video đã thích" : "Đã bỏ thích video",
      "success"
    );
  });

  // Watch Later button
  document.getElementById("watch-save-btn")?.addEventListener("click", (e) => {
    if (!currentWatchVideo) return;
    const isNowSaved = toggleSavedVideo(STORAGE_KEYS.WATCH_LATER, currentWatchVideo);
    const btn = e.currentTarget;
    btn.setAttribute("aria-pressed", String(isNowSaved));
    btn.querySelector(".material-icons").textContent = isNowSaved
      ? "playlist_add_check"
      : "playlist_add";
    syncHomeCardActionStates(currentWatchVideo.id);
    showToast(
      isNowSaved ? "Đã lưu vào Xem sau" : "Đã gỡ khỏi Xem sau",
      "success"
    );
  });

  // Completed lesson toggle
  document.getElementById("watch-complete-btn")?.addEventListener("click", (e) => {
    if (!currentWatchVideo) return;
    const list = getStoredArray(STORAGE_KEYS.COMPLETED);
    const idx = list.indexOf(currentWatchVideo.id);
    let completed = false;
    if (idx > -1) {
      list.splice(idx, 1);
    } else {
      list.push(currentWatchVideo.id);
      completed = true;
    }
    setStoredJson(STORAGE_KEYS.COMPLETED, list);
    const btn = e.currentTarget;
    btn.setAttribute("aria-pressed", String(completed));
    btn.querySelector(".material-icons").textContent = completed
      ? "check_circle"
      : "check_circle_outline";
    updateHomeProgressStat();
    renderCompletedBadges();
    showToast(
      completed ? "🎉 Đã đánh dấu hoàn thành bài học!" : "Đã bỏ đánh dấu hoàn thành",
      "success"
    );
  });

  // Share button with reset timer
  document.getElementById("watch-share-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const labelEl = btn.querySelector("span:last-child");
    const shareUrl = currentWatchVideo?.id && !currentWatchVideo.isLocal
      ? `https://www.youtube.com/watch?v=${currentWatchVideo.id}`
      : window.location.href;
    const shareData = {
      title: currentWatchVideo?.title || "Janaka Video",
      url: shareUrl,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        if (labelEl) labelEl.textContent = "Đã sao chép";
        showToast("Đã sao chép liên kết video!", "success");
        clearTimeout(shareResetTimer);
        shareResetTimer = setTimeout(() => {
          if (labelEl) labelEl.textContent = "Chia sẻ";
        }, 2000);
      } else {
        showToast("Trình duyệt không hỗ trợ sao chép tự động.", "warning");
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        showToast("Không thể chia sẻ video lúc này.", "error");
      }
    }
  });

  // Subscribe toggle
  document.querySelector(".btn-subscribe")?.addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const subscribed = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", String(subscribed));
    btn.textContent = subscribed ? "Đã đăng ký" : "Đăng ký";
    showToast(subscribed ? "Đã đăng ký kênh Janaka Video" : "Đã hủy đăng ký kênh");
  });

  // Recommendation filter chips
  document.querySelectorAll(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document
        .querySelectorAll(".filter-chip")
        .forEach((item) => item.classList.remove("active"));
      chip.classList.add("active");
      currentRecFilter = chip.dataset.recFilter || "all";
      if (currentWatchVideo) {
        loadWatchRecommendations(currentWatchVideo);
      }
    });
  });

  // Per-video Study Notes
  document.getElementById("note-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!currentWatchVideo) return;
    const input = document.getElementById("note-input");
    const text = input?.value.trim();
    if (!text) return;
    const notesMap = getStoredMap(STORAGE_KEYS.NOTES);
    const notes = Array.isArray(notesMap[currentWatchVideo.id])
      ? notesMap[currentWatchVideo.id]
      : [];
    notes.unshift({
      id: `${Date.now()}`,
      text,
      createdAt: new Date().toLocaleString("vi-VN"),
    });
    notesMap[currentWatchVideo.id] = notes;
    setStoredJson(STORAGE_KEYS.NOTES, notesMap);
    input.value = "";
    renderNotesForVideo(currentWatchVideo.id);
    showToast("Đã lưu ghi chú bài học!", "success");
  });

  // Comments (local session)
  document.getElementById("comment-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("comment-input");
    const list = document.getElementById("comments-list");
    const text = input?.value.trim();
    if (!input || !list || !text) return;
    const comment = document.createElement("article");
    comment.className = "comment-item";
    comment.innerHTML = `
      <div class="comment-avatar" aria-hidden="true">B</div>
      <div><strong>Bạn</strong><p>${escapeHtml(text)}</p></div>
    `;
    list.prepend(comment);
    input.value = "";
    showToast("Đã đăng bình luận!");
  });
}

function renderNotesForVideo(videoId) {
  const listEl = document.getElementById("notes-list");
  if (!listEl) return;
  const notesMap = getStoredMap(STORAGE_KEYS.NOTES);
  const notes = Array.isArray(notesMap[videoId]) ? notesMap[videoId] : [];
  if (notes.length === 0) {
    listEl.innerHTML = `<p class="settings-note">Chưa có ghi chú nào cho bài học này.</p>`;
    return;
  }
  listEl.innerHTML = notes
    .map(
      (note) => `
      <div class="note-item">
        <div>
          <p>${escapeHtml(note.text)}</p>
          <time>${escapeHtml(note.createdAt)}</time>
        </div>
        <button type="button" class="note-delete-btn" data-note-id="${escapeHtml(note.id)}" aria-label="Xóa ghi chú">
          <span class="material-icons" aria-hidden="true">delete_outline</span>
        </button>
      </div>`
    )
    .join("");
  listEl.querySelectorAll(".note-delete-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const updated = notes.filter((n) => n.id !== btn.dataset.noteId);
      notesMap[videoId] = updated;
      setStoredJson(STORAGE_KEYS.NOTES, notesMap);
      renderNotesForVideo(videoId);
    });
  });
}

function openWatchPage(videoData) {
  const safeUrl = sanitizeEmbedUrl(videoData.embedUrl, videoData.id);
  if (!safeUrl) {
    showToast("Liên kết video không hợp lệ.", "error");
    return;
  }

  // Stop any previously playing video/audio before switching
  stopAllMedia();

  currentWatchVideo = {
    ...videoData,
    embedUrl: safeUrl,
  };

  document.querySelectorAll(".view-section").forEach((v) => (v.style.display = "none"));
  const watchView = document.getElementById("view-watch");
  if (watchView) watchView.style.display = "block";
  document
    .querySelectorAll(".sidebar-item, .bottom-nav-item")
    .forEach((item) => item.classList.remove("active"));

  if (window.location.hash !== "#watch") {
    history.pushState({ view: "watch", videoId: videoData.id }, "", "#watch");
  }

  let player = document.getElementById("watch-iframe");
  if (safeUrl.startsWith("blob:")) {
    if (player?.tagName !== "VIDEO") {
      const videoPlayer = document.createElement("video");
      videoPlayer.id = "watch-iframe";
      videoPlayer.controls = true;
      videoPlayer.autoplay = true;
      videoPlayer.playsInline = true;
      player?.replaceWith(videoPlayer);
      player = videoPlayer;
    }
    player.src = safeUrl;
    player.load();
    player.play().catch(() => {});
  } else {
    if (player?.tagName !== "IFRAME") {
      const iframe = document.createElement("iframe");
      iframe.id = "watch-iframe";
      iframe.title = "Trình phát video học lập trình";
      iframe.allow =
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      iframe.allowFullscreen = true;
      player?.replaceWith(iframe);
      player = iframe;
    }
    player.title = videoData.title || "Trình phát video học lập trình";
    player.src = safeUrl.includes("autoplay=1")
      ? safeUrl
      : safeUrl.includes("?")
      ? `${safeUrl}&autoplay=1`
      : `${safeUrl}?autoplay=1`;
  }

  document.getElementById("watch-title").textContent = videoData.title || "Video";
  document.getElementById("watch-channel-name").textContent =
    videoData.meta?.split("•")[0]?.trim() || "Janaka Video";
  document.getElementById("watch-view-count").textContent =
    videoData.meta || "Janaka Video";
  document.getElementById("watch-date").textContent = videoData.category || "";
  const descEl = document.getElementById("watch-description");
  if (descEl) {
    descEl.textContent =
      videoData.description || "Khóa học lập trình chọn lọc trên Janaka Video.";
    descEl.dataset.expanded = "false";
    descEl.style.webkitLineClamp = "3";
  }
  const moreBtn = document.querySelector(".btn-more");
  if (moreBtn) moreBtn.textContent = "HIỆN THÊM";

  const isLiked = getStoredArray(STORAGE_KEYS.LIKED).some((v) => v.id === videoData.id);
  const isSaved = getStoredArray(STORAGE_KEYS.WATCH_LATER).some((v) => v.id === videoData.id);
  const isCompleted = getStoredArray(STORAGE_KEYS.COMPLETED).includes(videoData.id);

  const likeBtn = document.getElementById("watch-like-btn");
  const saveBtn = document.getElementById("watch-save-btn");
  const completeBtn = document.getElementById("watch-complete-btn");

  likeBtn?.setAttribute("aria-pressed", String(isLiked));
  if (likeBtn) likeBtn.querySelector(".material-icons").textContent = isLiked ? "thumb_up_alt" : "thumb_up";
  saveBtn?.setAttribute("aria-pressed", String(isSaved));
  if (saveBtn) saveBtn.querySelector(".material-icons").textContent = isSaved ? "playlist_add_check" : "playlist_add";
  completeBtn?.setAttribute("aria-pressed", String(isCompleted));
  if (completeBtn) completeBtn.querySelector(".material-icons").textContent = isCompleted ? "check_circle" : "check_circle_outline";

  if (window.innerWidth < 1025) setSidebarOpen(false);
  window.scrollTo({ top: 0, behavior: "smooth" });

  // Only record history when the user explicitly opens a video!
  if (!videoData.isLocal) {
    addToHistory(currentWatchVideo);
  }
  renderNotesForVideo(videoData.id);
  loadWatchRecommendations(currentWatchVideo);
}

async function loadWatchRecommendations(currentVideo) {
  const container = document.getElementById("watch-recommendations");
  if (!container) return;

  const currentId = currentVideo?.id;
  let videos = [];

  const apiConfigured =
    typeof youtubeAPI.isConfigured === "function"
      ? youtubeAPI.isConfigured()
      : Boolean(getApiBaseUrl());
  if (apiConfigured && currentRecFilter === "all") {
    container.innerHTML =
      '<div class="recommendation-loading"><span></span><span></span><span></span><p>Đang tải video liên quan...</p></div>';
    try {
      const remote = await youtubeAPI.searchVideos(currentVideo.title, 10);
      videos = remote.filter((v) => v?.id && v.id !== currentId).slice(0, 10);
    } catch (error) {
      console.warn("YouTube API unavailable; falling back to local catalog.", error.message);
    }
  }

  if (videos.length === 0) {
    const historyIds = new Set(getStoredArray(STORAGE_KEYS.HISTORY).map((v) => v.id));
    const currentCats = new Set(
      (currentVideo.category || "").toLowerCase().split(/\s+/).filter(Boolean)
    );
    let pool = getCatalogVideos().filter((v) => v.id !== currentId);

    if (currentRecFilter === "same" && currentCats.size > 0) {
      pool = pool.filter((v) =>
        (v.category || "")
          .toLowerCase()
          .split(/\s+/)
          .some((tag) => currentCats.has(tag))
      );
    } else if (currentRecFilter === "unwatched") {
      pool = pool.filter((v) => !historyIds.has(v.id));
    }

    videos = pool.slice(0, 10);
  }

  if (videos.length === 0) {
    container.innerHTML = `<p class="settings-note">Chưa có video phù hợp trong bộ lọc này.</p>`;
    return;
  }

  container.innerHTML = videos
    .map(
      (video) => `
      <a href="#" class="horizontal-video-card" data-video-id="${escapeHtml(video.id)}" data-category="${escapeHtml(video.category || "")}" data-description="${escapeHtml(video.description || "")}">
        <div class="thumbnail-side">
          <img loading="lazy" src="${escapeHtml(video.thumbnail || `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`)}" alt="${escapeHtml(video.title)}" />
        </div>
        <div class="info-side">
          <h4 class="video-title">${escapeHtml(video.title)}</h4>
          <p class="video-meta">${escapeHtml(video.channel || video.meta || "Janaka Video")}</p>
        </div>
      </a>`
    )
    .join("");

  container.querySelectorAll(".horizontal-video-card").forEach((link, idx) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const chosen = videos[idx];
      openWatchPage({
        id: chosen.id,
        title: chosen.title,
        meta: chosen.meta || `${chosen.channel || "Janaka Video"} • ${chosen.views || ""}`.trim(),
        category: chosen.category || "",
        description: chosen.description || "",
        thumbnail: chosen.thumbnail,
        embedUrl: buildNoCookieEmbed(chosen.id),
      });
    });
  });
}

// --- VIDEO ACTIONS (LIKE, WATCH LATER, HISTORY) ---

function setupVideoActions() {
  document.querySelectorAll("#home-video-grid .video-card").forEach((card) => {
    if (card.classList.contains("local-video-card")) return;
    const videoInfo = card.querySelector(".video-info");
    if (!videoInfo || videoInfo.querySelector(".video-actions")) return;

    const id = card.dataset.videoId;
    if (!id) return;

    const actionsDiv = document.createElement("div");
    actionsDiv.className = "video-actions";
    actionsDiv.innerHTML = `
      <button type="button" class="video-action-btn like-btn" data-id="${escapeHtml(id)}" title="Thích" aria-label="Thích video">
        <span class="material-icons" aria-hidden="true">favorite_border</span>
      </button>
      <button type="button" class="video-action-btn watchlater-btn" data-id="${escapeHtml(id)}" title="Xem sau" aria-label="Lưu xem sau">
        <span class="material-icons" aria-hidden="true">watch_later</span>
      </button>
    `;
    videoInfo.appendChild(actionsDiv);
    updateActionButtonStates(actionsDiv, id);
  });

  document.addEventListener("click", (e) => {
    const likeBtn = e.target.closest(".like-btn");
    const watchLaterBtn = e.target.closest(".watchlater-btn");

    if (likeBtn) {
      e.stopPropagation();
      const card = likeBtn.closest(".video-card");
      const videoData = extractVideoFromCard(card);
      if (!videoData) return;
      const added = toggleSavedVideo(STORAGE_KEYS.LIKED, videoData);
      updateActionButtonStates(likeBtn.parentElement, videoData.id);
      showToast(added ? "Đã thêm vào Video đã thích" : "Đã bỏ thích video", "success");
    }

    if (watchLaterBtn) {
      e.stopPropagation();
      const card = watchLaterBtn.closest(".video-card");
      const videoData = extractVideoFromCard(card);
      if (!videoData) return;
      const added = toggleSavedVideo(STORAGE_KEYS.WATCH_LATER, videoData);
      updateActionButtonStates(watchLaterBtn.parentElement, videoData.id);
      showToast(added ? "Đã lưu vào Xem sau" : "Đã gỡ khỏi Xem sau", "success");
    }
  });
}

function toggleSavedVideo(storageKey, videoData) {
  const saved = getStoredArray(storageKey);
  const index = saved.findIndex((v) => v.id === videoData.id);
  let added = false;
  if (index > -1) {
    saved.splice(index, 1);
  } else {
    saved.unshift({
      id: videoData.id,
      title: videoData.title,
      meta: videoData.meta,
      category: videoData.category || "",
      description: videoData.description || "",
      thumbnail: videoData.thumbnail || `https://i.ytimg.com/vi/${videoData.id}/hqdefault.jpg`,
      embedUrl: videoData.isLocal ? "" : buildNoCookieEmbed(videoData.id),
    });
    added = true;
  }
  setStoredJson(storageKey, saved);
  return added;
}

function addToHistory(videoData) {
  if (!videoData?.id || videoData.isLocal) return;
  const history = getStoredArray(STORAGE_KEYS.HISTORY).filter((v) => v.id !== videoData.id);
  history.unshift({
    id: videoData.id,
    title: videoData.title,
    meta: videoData.meta,
    category: videoData.category || "",
    description: videoData.description || "",
    thumbnail: videoData.thumbnail || `https://i.ytimg.com/vi/${videoData.id}/hqdefault.jpg`,
    embedUrl: buildNoCookieEmbed(videoData.id),
    watchedAt: new Date().toISOString(),
  });
  if (history.length > 50) history.pop();
  setStoredJson(STORAGE_KEYS.HISTORY, history);
}

function updateActionButtonStates(container, videoId) {
  const isLiked = getStoredArray(STORAGE_KEYS.LIKED).some((v) => v.id === videoId);
  const isWatchLater = getStoredArray(STORAGE_KEYS.WATCH_LATER).some((v) => v.id === videoId);
  const likeBtn = container.querySelector(".like-btn");
  const watchLaterBtn = container.querySelector(".watchlater-btn");
  if (likeBtn) {
    likeBtn.classList.toggle("active", isLiked);
    likeBtn.setAttribute("aria-pressed", String(isLiked));
    likeBtn.querySelector(".material-icons").textContent = isLiked
      ? "favorite"
      : "favorite_border";
  }
  if (watchLaterBtn) {
    watchLaterBtn.classList.toggle("active", isWatchLater);
    watchLaterBtn.setAttribute("aria-pressed", String(isWatchLater));
  }
}

function syncHomeCardActionStates(videoId) {
  const card = document.querySelector(`#home-video-grid .video-card[data-video-id="${CSS.escape(videoId)}"]`);
  const actions = card?.querySelector(".video-actions");
  if (actions) updateActionButtonStates(actions, videoId);
}

function renderSavedVideos(containerId, storageKey) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const videos = getStoredArray(storageKey);
  if (videos.length === 0) {
    const emptyMessages = {
      [STORAGE_KEYS.HISTORY]: "📺 Chưa có video nào trong lịch sử xem.",
      [STORAGE_KEYS.LIKED]: "❤️ Chưa có video nào được thích.",
      [STORAGE_KEYS.WATCH_LATER]: "⏰ Chưa có video nào trong danh sách xem sau.",
    };
    container.innerHTML = `<p class="empty-state">${
      emptyMessages[storageKey] || "Không có video."
    }</p>`;
    return;
  }

  container.innerHTML = videos
    .map(
      (video) => `
      <article class="video-card" data-video-id="${escapeHtml(video.id)}" data-category="${escapeHtml(video.category || "")}" data-description="${escapeHtml(video.description || "")}">
        <div class="video-thumbnail facade-thumb">
          <img src="${escapeHtml(video.thumbnail || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`)}" alt="${escapeHtml(video.title)}" loading="lazy" />
          <span class="play-badge" aria-hidden="true"><span class="material-icons">play_arrow</span></span>
        </div>
        <div class="video-info">
          <h3 class="video-title">${escapeHtml(video.title)}</h3>
          <p class="video-meta">${escapeHtml(video.meta || "Janaka Video")}</p>
          <button type="button" class="btn-secondary remove-saved-btn" data-storage="${escapeHtml(storageKey)}" data-id="${escapeHtml(video.id)}">
            Xóa
          </button>
        </div>
      </article>`
    )
    .join("");

  container.querySelectorAll(".remove-saved-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.storage;
      const id = btn.dataset.id;
      const filtered = getStoredArray(key).filter((v) => v.id !== id);
      setStoredJson(key, filtered);
      renderSavedVideos(containerId, storageKey);
      syncHomeCardActionStates(id);
      showToast("Đã xóa video khỏi danh sách.");
    });
  });
}

function loadExploreVideos() {
  const container = document.getElementById("explore-content");
  if (!container) return;
  container.innerHTML = "";
  const videos = getCatalogVideos();
  container.innerHTML = videos
    .map(
      (video) => `
      <article class="video-card" data-video-id="${escapeHtml(video.id)}" data-category="${escapeHtml(video.category)}" data-description="${escapeHtml(video.description)}">
        <div class="video-thumbnail facade-thumb">
          <img src="${escapeHtml(video.thumbnail)}" alt="${escapeHtml(video.title)}" loading="lazy" />
          <span class="play-badge" aria-hidden="true"><span class="material-icons">play_arrow</span></span>
          <span class="category-pill-badge">${escapeHtml(video.category.split(" ")[0] || "Code")}</span>
        </div>
        <div class="video-info">
          <h3 class="video-title">${escapeHtml(video.title)}</h3>
          <p class="video-meta">${escapeHtml(video.meta)}</p>
        </div>
      </article>`
    )
    .join("");
}

// --- VIEW HANDLERS ---

function setupViewHandlers() {
  document.getElementById("clear-history")?.addEventListener("click", () => {
    if (getStoredArray(STORAGE_KEYS.HISTORY).length === 0) {
      showToast("Lịch sử xem đang trống.");
      return;
    }
    if (confirm("Bạn có chắc muốn xóa toàn bộ lịch sử xem?")) {
      localStorage.removeItem(STORAGE_KEYS.HISTORY);
      renderSavedVideos("history-content", STORAGE_KEYS.HISTORY);
      showToast("Đã xóa lịch sử xem!", "success");
    }
  });

  document.getElementById("send-feedback")?.addEventListener("click", () => {
    const textarea = document.getElementById("feedback-text");
    if (textarea && textarea.value.trim()) {
      textarea.value = "";
      showToast("Cảm ơn bạn đã gửi phản hồi cho Janaka!", "success");
    } else {
      showToast("Vui lòng nhập nội dung phản hồi.", "warning");
    }
  });
}

// --- SEARCH & CATEGORY FILTERS ---

let activeCategory = "Tất cả";

function applyHomeFilters() {
  const inputEl = document.getElementById("main-search-input");
  const clearBtn = document.getElementById("clear-search-btn");
  const statusEl = document.getElementById("home-filter-status");
  const query = (inputEl?.value || "").trim().toLowerCase();
  if (clearBtn) clearBtn.style.display = query ? "grid" : "none";

  const cards = document.querySelectorAll("#home-video-grid .video-card");
  const emptyState = document.getElementById("home-empty-state");

  const historyIds = new Set(getStoredArray(STORAGE_KEYS.HISTORY).map((v) => v.id));
  const likedAndHistory = [
    ...getStoredArray(STORAGE_KEYS.LIKED),
    ...getStoredArray(STORAGE_KEYS.HISTORY),
  ];
  const recommendedTags = new Set();
  likedAndHistory.forEach((v) => {
    (v.category || "")
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1)
      .forEach((t) => recommendedTags.add(t));
  });

  let visibleCount = 0;

  cards.forEach((card) => {
    const title = card.querySelector(".video-title")?.textContent.toLowerCase() || "";
    const meta = card.querySelector(".video-meta")?.textContent.toLowerCase() || "";
    const category = (card.dataset.category || "").toLowerCase();
    const desc = (card.dataset.description || "").toLowerCase();
    const id = card.dataset.videoId || card.dataset.localVideoId || "";

    const matchesSearch =
      !query ||
      title.includes(query) ||
      meta.includes(query) ||
      category.includes(query) ||
      desc.includes(query);

    let matchesCategory = true;
    if (activeCategory === "Đã xem") {
      matchesCategory = historyIds.has(id);
    } else if (activeCategory === "Đề Xuất") {
      if (recommendedTags.size === 0) {
        matchesCategory = true;
      } else {
        matchesCategory =
          !historyIds.has(id) &&
          category.split(/\s+/).some((tag) => recommendedTags.has(tag));
      }
    } else if (activeCategory !== "Tất cả") {
      matchesCategory = category.includes(activeCategory.toLowerCase());
    }

    const show = matchesSearch && matchesCategory;
    card.style.display = show ? "flex" : "none";
    if (show) visibleCount += 1;
  });

  if (statusEl) {
    if (query || activeCategory !== "Tất cả") {
      statusEl.textContent = query
        ? `Tìm thấy ${visibleCount} kết quả cho “${inputEl.value.trim()}”${
            activeCategory !== "Tất cả" ? ` trong ${activeCategory}` : ""
          }`
        : `${visibleCount} bài học trong danh mục “${activeCategory}”`;
      statusEl.style.display = "block";
    } else {
      statusEl.style.display = "none";
    }
  }

  if (emptyState) {
    if (visibleCount === 0) {
      emptyState.textContent = query
        ? `Không tìm thấy video nào khớp với “${query}”.`
        : `Chưa có video nào trong danh mục “${activeCategory}”.`;
      emptyState.style.display = "block";
    } else {
      emptyState.style.display = "none";
    }
  }
}

function setupSearch() {
  const searchForm = document.querySelector(".search-form");
  const searchInput = document.getElementById("main-search-input");
  if (!searchInput) return;

  const ensureHomeAndFilter = () => {
    const homeView = document.getElementById("view-home");
    if (homeView && homeView.style.display === "none") {
      navigateToView("home");
    }
    applyHomeFilters();
  };

  searchInput.addEventListener("input", applyHomeFilters);
  document.getElementById("clear-search-btn")?.addEventListener("click", () => {
    searchInput.value = "";
    applyHomeFilters();
    searchInput.focus();
  });
  searchForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    ensureHomeAndFilter();
    if (window.innerWidth <= 768) {
      document.getElementById("headerSearchBar")?.classList.remove("mobile-open");
      document.getElementById("mobileSearchToggle")?.setAttribute("aria-expanded", "false");
    }
  });
}

function setupCategoryFilters() {
  const items = document.querySelectorAll(".category-item");
  items.forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      items.forEach((cat) => {
        cat.classList.remove("active");
        cat.removeAttribute("aria-current");
      });
      item.classList.add("active");
      item.setAttribute("aria-current", "page");
      activeCategory = item.textContent.trim();
      applyHomeFilters();
    });
  });
}

// --- SETTINGS VIEW ---

function refreshSettingsStatus() {
  const input = document.getElementById("api-base-url");
  const status = document.getElementById("api-status-text");
  const url = getApiBaseUrl();
  if (input) input.value = url;
  if (status) {
    status.textContent = url
      ? `Đang cấu hình Backend: ${url}`
      : "Đang chạy chế độ Offline / Local (không gửi request mạng gây lỗi).";
  }
}

function setupSettings() {
  document.getElementById("dark-mode-toggle")?.addEventListener("change", (e) => {
    const next = e.target.checked ? "dark" : "light";
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, next);
    } catch {
      // ignore
    }
    applyTheme(next);
  });

  document.getElementById("save-api-url-btn")?.addEventListener("click", () => {
    const val = (document.getElementById("api-base-url")?.value || "").trim().replace(/\/+$/, "");
    if (val && !/^https?:\/\/.+/.test(val)) {
      showToast("URL backend phải bắt đầu bằng http:// hoặc https://", "error");
      return;
    }
    if (val) {
      localStorage.setItem(STORAGE_KEYS.API_URL, val);
      showToast("Đã lưu địa chỉ Backend API!", "success");
    } else {
      localStorage.removeItem(STORAGE_KEYS.API_URL);
      showToast("Đã chuyển sang chế độ Offline.", "info");
    }
    refreshSettingsStatus();
    updateAccountView();
  });

  document.getElementById("clear-api-url-btn")?.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEYS.API_URL);
    refreshSettingsStatus();
    updateAccountView();
    showToast("Đã chuyển sang chế độ Offline.", "info");
  });

  document.getElementById("export-data-btn")?.addEventListener("click", () => {
    const dump = {
      exportedAt: new Date().toISOString(),
      history: getStoredArray(STORAGE_KEYS.HISTORY),
      liked: getStoredArray(STORAGE_KEYS.LIKED),
      watchLater: getStoredArray(STORAGE_KEYS.WATCH_LATER),
      completed: getStoredArray(STORAGE_KEYS.COMPLETED),
      notes: getStoredMap(STORAGE_KEYS.NOTES),
      game: {
        coins: localStorage.getItem("game_coins") || "0",
        xp: localStorage.getItem("game_xp") || "0",
        streak: localStorage.getItem("game_streak") || "0",
        lastPlayed: localStorage.getItem("game_last_played") || "",
      },
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `janaka-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Đã xuất bản sao lưu JSON!", "success");
  });

  const importInput = document.getElementById("import-data-input");
  document.getElementById("import-data-btn")?.addEventListener("click", () => {
    importInput?.click();
  });
  importInput?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (Array.isArray(parsed.history)) setStoredJson(STORAGE_KEYS.HISTORY, parsed.history);
      if (Array.isArray(parsed.liked)) setStoredJson(STORAGE_KEYS.LIKED, parsed.liked);
      if (Array.isArray(parsed.watchLater)) setStoredJson(STORAGE_KEYS.WATCH_LATER, parsed.watchLater);
      if (Array.isArray(parsed.completed)) setStoredJson(STORAGE_KEYS.COMPLETED, parsed.completed);
      if (parsed.notes && typeof parsed.notes === "object") setStoredJson(STORAGE_KEYS.NOTES, parsed.notes);
      updateHomeProgressStat();
      renderCompletedBadges();
      showToast("Đã nhập dữ liệu sao lưu thành công!", "success");
    } catch {
      showToast("File JSON sao lưu không hợp lệ.", "error");
    } finally {
      e.target.value = "";
    }
  });

  document.getElementById("clear-all-data")?.addEventListener("click", () => {
    if (!confirm("Bạn có chắc muốn xóa TẤT CẢ dữ liệu học tập cục bộ?")) return;
    Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
    ["game_coins", "game_xp", "game_streak", "game_level", "game_last_played"].forEach((k) =>
      localStorage.removeItem(k)
    );
    showToast("Đã xóa toàn bộ dữ liệu.", "success");
    setTimeout(() => location.reload(), 600);
  });

  refreshSettingsStatus();
}

// --- 3D BOOK LIBRARY (SINGLE BINDING + JAVA ADDED) ---

function initializeBookLibrary() {
  if (bookLibraryInitialized) return;
  const books = document.querySelectorAll(".book");
  const bookModal = document.getElementById("book-modal");
  const closeModal = document.getElementById("close-book-modal-btn");
  if (!books.length || !bookModal) return;

  books.forEach((book) => {
    const open = () => showBookContent(book.getAttribute("data-language"));
    book.addEventListener("click", open);
    book.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
  });

  closeModal?.addEventListener("click", closeBookModal);
  bookModal.addEventListener("click", (e) => {
    if (e.target === bookModal) closeBookModal();
  });

  bookLibraryInitialized = true;
}

function closeBookModal() {
  const bookModal = document.getElementById("book-modal");
  if (bookModal) bookModal.style.display = "none";
}

function showBookContent(language) {
  const bookModal = document.getElementById("book-modal");
  const bookContent = document.getElementById("book-content");
  if (!bookModal || !bookContent) return;

  const BOOKS = {
    c: `<h2>Ngôn ngữ lập trình C</h2><p><strong>C</strong> là ngôn ngữ lập trình hệ thống mạnh mẽ do Dennis Ritchie phát triển năm 1972.</p><h3>Khái niệm cốt lõi</h3><ul><li>Biến & kiểu dữ liệu: <code>int</code>, <code>float</code>, <code>char</code>, <code>double</code></li><li>Cấu trúc điều khiển: <code>if-else</code>, <code>for</code>, <code>while</code>, <code>switch</code></li><li>Con trỏ & quản lý bộ nhớ (<code>malloc</code>/<code>free</code>)</li></ul><pre><code>#include &lt;stdio.h&gt;\n\nint main() {\n    printf("Hello, World!\\n");\n    return 0;\n}</code></pre>`,
    python: `<h2>Python</h2><p><strong>Python</strong> nổi bật với cú pháp rõ ràng, hệ sinh thái phong phú cho AI, Backend và Automation.</p><h3>Ví dụ cơ bản</h3><pre><code>def greet(name: str) -&gt; str:\n    return f"Hello, {name}!"\n\nprint(greet("Coder"))</code></pre><h3>Ứng dụng</h3><ul><li>AI / Machine Learning & Data Science</li><li>Web Backend (Django, FastAPI, Flask)</li><li>Automation & Scripting</li></ul>`,
    javascript: `<h2>JavaScript</h2><p><strong>JavaScript</strong> là ngôn ngữ trung tâm của Web hiện đại (Frontend &amp; Backend với Node.js).</p><h3>Ví dụ ES6+</h3><pre><code>const greet = (name) =&gt; \`Hello, \${name}!\`;\nconst user = { name: "Janaka", role: "Developer" };\nconsole.log(greet(user.name));</code></pre><h3>Nên học tiếp</h3><ul><li>DOM, Events, Fetch &amp; Async/Await</li><li>TypeScript, React / Vue, Node.js</li></ul>`,
    java: `<h2>Java</h2><p><strong>Java</strong> là ngôn ngữ hướng đối tượng (OOP) mạnh mẽ, chạy đa nền tảng nhờ JVM, rất phổ biến trong hệ thống doanh nghiệp &amp; Android.</p><h3>Khái niệm cốt lõi</h3><ul><li>OOP: Encapsulation, Inheritance, Polymorphism, Abstraction</li><li>Collections Framework (<code>List</code>, <code>Set</code>, <code>Map</code>)</li><li>Spring Boot cho REST API &amp; Microservices</li></ul><pre><code>public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, Java!");\n    }\n}</code></pre>`,
    html: `<h2>HTML5</h2><p><strong>HTML5</strong> định nghĩa cấu trúc và ngữ nghĩa của trang web.</p><pre><code>&lt;!DOCTYPE html&gt;\n&lt;html lang="vi"&gt;\n  &lt;head&gt;&lt;meta charset="UTF-8"&gt;&lt;title&gt;Janaka&lt;/title&gt;&lt;/head&gt;\n  &lt;body&gt;&lt;main&gt;&lt;h1&gt;Chào mừng!&lt;/h1&gt;&lt;/main&gt;&lt;/body&gt;\n&lt;/html&gt;</code></pre>`,
    css: `<h2>CSS3</h2><p><strong>CSS3</strong> tạo bố cục, màu sắc, hiệu ứng và giao diện Responsive với Flexbox, Grid và Custom Properties.</p><pre><code>.grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));\n  gap: 20px;\n}</code></pre>`,
    react: `<h2>React</h2><p><strong>React</strong> xây dựng giao diện dựa trên Component và quản lý trạng thái bằng Hooks.</p><pre><code>import { useState } from 'react';\n\nfunction Counter() {\n  const [count, setCount] = useState(0);\n  return &lt;button onClick={() =&gt; setCount(c =&gt; c + 1)}&gt;Count: {count}&lt;/button&gt;;\n}</code></pre>`,
    node: `<h2>Node.js</h2><p><strong>Node.js</strong> chạy JavaScript phía server với mô hình I/O bất đồng bộ hiệu năng cao.</p><pre><code>const http = require('http');\nhttp.createServer((req, res) =&gt; {\n  res.writeHead(200, { 'Content-Type': 'text/plain' });\n  res.end('Hello from Node.js!\\n');\n}).listen(3000);</code></pre>`,
    algorithms: `<h2>Thuật toán (DSA)</h2><p><strong>Cấu trúc dữ liệu &amp; Thuật toán</strong> là nền tảng tối ưu hiệu năng chương trình.</p><pre><code>function binarySearch(arr, target) {\n  let left = 0, right = arr.length - 1;\n  while (left &lt;= right) {\n    const mid = Math.floor((left + right) / 2);\n    if (arr[mid] === target) return mid;\n    if (arr[mid] &lt; target) left = mid + 1;\n    else right = mid - 1;\n  }\n  return -1;\n}</code></pre>`,
    database: `<h2>Cơ sở dữ liệu</h2><p>Kết hợp SQL (PostgreSQL, MySQL) cho dữ liệu quan hệ và NoSQL (MongoDB, Redis) cho dữ liệu linh hoạt/cache.</p><pre><code>SELECT u.name, COUNT(o.id) AS total_orders\nFROM users u\nLEFT JOIN orders o ON o.user_id = u.id\nGROUP BY u.id;</code></pre>`,
    security: `<h2>An ninh mạng (Web Security)</h2><p>Bảo vệ ứng dụng khỏi XSS, CSRF, SQL Injection, Path Traversal và rò rỉ dữ liệu nhạy cảm.</p><ul><li>Luôn validate &amp; sanitize đầu vào phía server</li><li>Hash mật khẩu bằng bcrypt/Argon2</li><li>Áp dụng phân quyền, rate limit &amp; HTTPS</li></ul>`,
    ai: `<h2>Trí tuệ nhân tạo (AI / ML)</h2><p>Tìm hiểu Machine Learning, Deep Learning, LLM và cách tích hợp AI an toàn vào sản phẩm thực tế.</p><ul><li>Thư viện phổ biến: PyTorch, scikit-learn, NumPy</li><li>Kỹ thuật LLM: Prompt Engineering, RAG, Embeddings</li></ul>`,
  };

  bookContent.innerHTML =
    BOOKS[language] ||
    `<h2>Thông tin đang được cập nhật</h2><p>Nội dung cho chủ đề này sẽ sớm được bổ sung.</p>`;
  bookModal.style.display = "flex";
}

// --- CODING GAMES (FIXED DATA, ESCAPING, TIMERS & STREAK) ---

const GAME_DATA = {
  quiz: [
    { question: "typeof null trả về gì?", options: ["object", "null", "undefined", "number"], correct: 0 },
    { question: "Phương thức nào chuyển Object sang chuỗi JSON?", options: ["JSON.parse()", "JSON.stringify()", "JSON.toString()", "JSON.convert()"], correct: 1 },
    { question: "CSS: display: flex mặc định flex-direction là?", options: ["column", "row", "row-reverse", "inline"], correct: 1 },
    { question: "Thẻ HTML nào tạo danh sách có thứ tự?", options: ["<ul>", "<dl>", "<ol>", "<li>"], correct: 2 },
    { question: "Toán tử '===' so sánh gì?", options: ["Chỉ giá trị", "Chỉ kiểu dữ liệu", "Cả giá trị lẫn kiểu dữ liệu", "Không gì cả"], correct: 2 },
    { question: "DOM là viết tắt của?", options: ["Data Object Model", "Document Object Model", "Digital Object Mode", "Document Over Model"], correct: 1 },
    { question: "Sự kiện click trong React viết là?", options: ["onclick", "onClick", "on-click", "@click"], correct: 1 },
    { question: "var, let, const: cái nào có block scope?", options: ["var", "let, const", "tất cả", "không cái nào"], correct: 1 },
  ],
  debug: [
    { code: "function sum(a, b) {\n  return a + b;\n__ // Thiếu dấu đóng hàm", target: "__", answer: "}" },
    { code: "const colors = ['red', 'green', 'blue'];\nconsole.log(colors[3]); // Muốn in 'blue'", target: "colors[3]", answer: "2" },
    { code: "let x = 10;\nif (x = 20) { // Dùng gán thay vì so sánh nghiêm ngặt\n  console.log('Equal');\n}", target: "x = 20", answer: "===" },
    { code: "btn.addEventListner('click', run); // Sai chính tả tên hàm", target: "addEventListner", answer: "addEventListener" },
    { code: "const arr = [1, 2, 3];\nconsole.log(arr.lenght); // Sai chính tả thuộc tính", target: "lenght", answer: "length" },
    { code: "const obj = { name: 'John' };\nconsole.log(obj.nmae); // Sai chính tả property", target: "nmae", answer: "name" },
    { code: "let arr = [1, 2, 3];\narr = arr.map(x => { x * 2; }); // Block body thiếu từ khóa trả về", target: "{ x * 2; }", answer: "return" },
  ],
  fill: [
    { code: "let numbers = [1, 2, 3];\nnumbers.__(4); // Thêm phần tử vào cuối mảng", answer: "push" },
    { code: "document.__('h1'); // Chọn thẻ đầu tiên theo CSS selector", answer: "querySelector" },
    { code: "localStorage.__('key', 'value'); // Lưu dữ liệu", answer: "setItem" },
    { code: "setTimeout(() => console.log('Hi'), 1000); // Đơn vị là __", answer: "ms" },
    { code: "const users = [{ name: 'John' }];\nconst names = users.map(u => u.__);", answer: "name" },
    { code: "function greet(name) {\n  return `Hello, ${__}!`;\n}", answer: "name" },
  ],
  output: [
    { code: "console.log(2 + '2');", options: ["4", "22", "NaN", "Error"], correct: 1 },
    { code: "console.log(Boolean(''));", options: ["true", "false", "undefined", "null"], correct: 1 },
    { code: "console.log(typeof NaN);", options: ["number", "NaN", "undefined", "object"], correct: 0 },
    { code: "let a = [1, 2]; let b = a; b.push(3); console.log(a);", options: ["[1, 2]", "[1, 2, 3]", "[1, 2, 3, 3]", "Error"], correct: 1 },
  ],
  puzzle: [
    { lines: ["function sayHello() {", "  console.log('Hello');", "}", "sayHello();"] },
    { lines: ["const btn = document.querySelector('button');", "btn.addEventListener('click', () => {", "  console.log('Clicked!');", "});"] },
    { lines: ["let i = 0;", "while (i < 5) {", "  console.log(i);", "  i++;", "}"] },
  ],
  flashcards: [
    { term: "Hoisting", desc: "Cơ chế đưa khai báo biến/hàm lên đầu phạm vi (scope) trước khi thực thi." },
    { term: "Closure", desc: "Hàm ghi nhớ phạm vi lexical (các biến bên ngoài) nơi nó được tạo ra." },
    { term: "Promise", desc: "Đối tượng đại diện cho kết quả trong tương lai của tác vụ bất đồng bộ." },
    { term: "Event Bubbling", desc: "Sự kiện lan truyền ngược từ phần tử con lên các phần tử cha." },
    { term: "API", desc: "Application Programming Interface - Giao diện lập trình ứng dụng." },
  ],
  multichoice: [
    { question: "Các kiểu dữ liệu nguyên thủy trong JS?", options: ["String", "Number", "Array", "Boolean", "Object", "null", "undefined"], correct: [0, 1, 3, 5, 6] },
    { question: "Thẻ HTML nào mặc định là inline?", options: ["div", "span", "a", "p", "img", "h1", "section"], correct: [1, 2, 4] },
    { question: "Framework/Library của JavaScript?", options: ["React", "Laravel", "Vue", "Django", "Angular", "jQuery", "Express"], correct: [0, 2, 4, 5, 6] },
    { question: "Các phương thức array trong JS?", options: ["push()", "pop()", "shift()", "unshift()", "splice()", "sort()", "reverse()"], correct: [0, 1, 2, 3, 4, 5, 6] },
    { question: "Các hook tích hợp sẵn trong React?", options: ["useState", "useEffect", "useContext", "useReducer", "useMemo", "useCallback"], correct: [0, 1, 2, 3, 4, 5] },
  ],
  typing: [
    "const sum = (a, b) => a + b;",
    "import React, { useState } from 'react';",
    "export default function App() { return <h1>Hi</h1>; }",
    "array.filter(item => item.active).map(i => i.value);",
  ],
  sql: [
    { type: "fill", code: "SELECT * __ users WHERE id = 1;", answer: "FROM" },
    { type: "quiz", question: "Lệnh nào dùng để thêm dữ liệu mới?", options: ["INSERT", "UPDATE", "ADD", "CREATE"], correct: 0 },
    { type: "fill", code: "SELECT COUNT(*) FROM orders GROUP __ user_id;", answer: "BY" },
    { type: "quiz", question: "Khóa chính trong SQL là gì?", options: ["PRIMARY KEY", "UNIQUE KEY", "FOREIGN KEY", "MAIN KEY"], correct: 0 },
    { type: "fill", code: "DELETE FROM users __ id = 5;", answer: "WHERE" },
  ],
  css: [
    { type: "quiz", question: "CSS là viết tắt của?", options: ["Cascading Style Sheets", "Creative Style System", "Computer Style Sheets", "Colorful Style Sheets"], correct: 0 },
    { type: "fill", code: "display: __; // Bố cục 1 chiều linh hoạt", answer: "flex" },
    { type: "quiz", question: "Thuộc tính nào đổi màu chữ?", options: ["color", "font-color", "text-color", "background"], correct: 0 },
    { type: "fill", code: "div { margin: 0 __; } // Căn giữa block ngang", answer: "auto" },
    { type: "quiz", question: "z-index hoạt động trên phần tử flex/grid hoặc position nào?", options: ["relative/absolute/fixed/sticky", "static", "block", "inline"], correct: 0 },
  ],
  algorithm: [
    { type: "quiz", question: "Độ phức tạp thời gian của Binary Search?", options: ["O(log n)", "O(n)", "O(n^2)", "O(1)"], correct: 0 },
    { type: "fill", code: "if (arr[j] __ arr[j + 1]) swap(); // Sắp xếp tăng dần", answer: ">" },
    { type: "quiz", question: "Cấu trúc dữ liệu nào hoạt động theo LIFO?", options: ["Stack", "Queue", "Array", "Tree"], correct: 0 },
    { type: "fill", code: "function fact(n) {\n  if (n <= 1) return 1;\n  return n * __(n - 1);\n}", answer: "fact" },
  ],
  regex: [
    { type: "quiz", question: "/\\d+/ khớp với gì?", options: ["Số", "Chữ cái", "Khoảng trắng", "Ký tự đặc biệt"], correct: 0 },
    { type: "fill", code: "const regex = /hello/__.test('HELLO'); // Không phân biệt hoa thường", answer: "i" },
    { type: "quiz", question: "Ký tự nào đại diện bắt đầu chuỗi?", options: ["^", "$", "*", "?"], correct: 0 },
    { type: "fill", code: "const isEmail = /^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$/.__('a@b.vn');", answer: "test" },
    { type: "quiz", question: "Flag nào dùng cho tìm kiếm nhiều dòng (multiline)?", options: ["g", "i", "m", "s"], correct: 2 },
  ],
  bug_buster: [
    { type: "debug", code: "function add(a, b) {\n  return a - b; // Cần cộng 2 số\n}", target: "-", answer: "+" },
    { type: "debug", code: "let x = 10;\nif (x = 5) { // Đang gán thay vì so sánh bằng\n  console.log('Equal');\n}", target: "x = 5", answer: "===" },
    { type: "debug", code: "const arr = [1, 2];\narr = [3, 4]; // Không thể gán lại biến const", target: "const", answer: "let" },
    { type: "debug", code: "const obj = { name: 'John' };\nconsole.log(obj.nmae); // Sai tên thuộc tính", target: "nmae", answer: "name" },
    { type: "debug", code: "let x = '5';\nif (x === 5) {\n  console.log('Equal');\n} // Ép kiểu x sang số trước khi so sánh nghiêm ngặt (vd: Number(x) === 5)", target: "x === 5", answer: "Number(x) === 5" },
  ],
  react: [
    { type: "quiz", question: "Hook nào dùng để quản lý side-effects?", options: ["useEffect", "useState", "useContext", "useReducer"], correct: 0 },
    { type: "fill", code: "const [count, setCount] = __(0);", answer: "useState" },
    { type: "quiz", question: "JSX là viết tắt của?", options: ["JavaScript XML", "Java Syntax Extension", "JSON Xylophone", "JS XML"], correct: 0 },
    { type: "fill", code: "useEffect(() => {\n  console.log('Mounted');\n}, __); // Chỉ chạy 1 lần khi mount", answer: "[]" },
    { type: "debug", code: "return (\n  <h1>Hello</h1>\n  <p>World</p> // Thiếu React Fragment bọc ngoài\n);", target: "<h1>Hello</h1>\n  <p>World</p>", answer: "<>...</>" },
    { type: "quiz", question: "Props trong React có tính chất nào?", options: ["Mutable (đổi trực tiếp)", "Read-only (chỉ đọc)", "Tự động lưu DB", "Không truyền được hàm"], correct: 1 },
    { type: "fill", code: "const Greeting = (__) => <div>Hello</div>;", answer: "props" },
  ],
  node: [
    { type: "quiz", question: "Framework phổ biến nhất cho Node.js?", options: ["Express", "Django", "Laravel", "Spring"], correct: 0 },
    { type: "fill", code: "app.__(3000, () => console.log('Run'));", answer: "listen" },
    { type: "quiz", question: "Biến __dirname trong CommonJS chứa gì?", options: ["Đường dẫn thư mục của file hiện tại", "Tên file hiện tại", "Tên user", "Home dir"], correct: 0 },
    { type: "fill", code: "const fs = require('__');", answer: "fs" },
    { type: "quiz", question: "Phương thức nào đọc file bất đồng bộ (callback)?", options: ["fs.readFileSync", "fs.readFile", "fs.read", "fs.openSync"], correct: 1 },
    { type: "fill", code: "http.createServer((__, res) => {\n  res.end('Hello');\n});", answer: "req" },
  ],
  python: [
    { type: "quiz", question: "Cách khai báo hàm trong Python?", options: ["def my_func():", "function myFunc()", "func myFunc()", "define my()"], correct: 0 },
    { type: "fill", code: "print('Hello ' __ 'World') # Nối chuỗi", answer: "+" },
    { type: "quiz", question: "List trong Python tương đương nhất với cấu trúc nào trong JS?", options: ["Array", "Object", "Set", "Map"], correct: 0 },
    { type: "fill", code: "for i __ range(5):", answer: "in" },
    { type: "debug", code: "if x > 5\n  print('Yes') # Thiếu dấu kết thúc điều kiện", target: "if x > 5", answer: ":" },
    { type: "quiz", question: "Từ khóa nào khai báo lớp (class) trong Python?", options: ["class", "def", "function", "object"], correct: 0 },
    { type: "fill", code: "my_list = [1, 2, 3]\nprint(len(__)) # In ra 3", answer: "my_list" },
  ],
};

let currentGame = {
  type: null,
  data: [],
  currentIndex: 0,
  timer: null,
  pendingTimeout: null,
  locked: false,
  timeLeft: 60,
  puzzleProgress: 0,
};

function clearGameTimers() {
  clearInterval(currentGame.timer);
  clearTimeout(currentGame.pendingTimeout);
  currentGame.timer = null;
  currentGame.pendingTimeout = null;
}

function initCodingGames() {
  document.querySelectorAll(".game-card[data-game]").forEach((card) => {
    const launch = () => startGame(card.dataset.game);
    card.addEventListener("click", launch);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        launch();
      }
    });
  });

  document.getElementById("close-game-modal-btn")?.addEventListener("click", closeGameModal);
  document.getElementById("game-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "game-modal") closeGameModal();
  });

  updateGameHeader();
}

function updateGameHeader() {
  const coins = Number.parseInt(localStorage.getItem("game_coins") || "0", 10) || 0;
  const streak = Number.parseInt(localStorage.getItem("game_streak") || "0", 10) || 0;
  const xp = Number.parseInt(localStorage.getItem("game_xp") || "0", 10) || 0;
  const level = Math.floor(xp / 100) + 1;
  const xpProgress = xp % 100;

  const coinsEl = document.getElementById("player-coins");
  const streakEl = document.getElementById("player-streak");
  const levelEl = document.getElementById("player-level");
  const barEl = document.getElementById("player-xp-bar");

  if (coinsEl) coinsEl.textContent = String(coins);
  if (streakEl) streakEl.textContent = String(streak);
  if (levelEl) levelEl.textContent = `Level ${level}`;
  if (barEl) barEl.style.width = `${xpProgress}%`;
  localStorage.setItem("game_level", String(level));
}

function getDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

function updateStreak() {
  const today = getDateKey();
  const lastPlayed = localStorage.getItem("game_last_played");
  if (lastPlayed === today) return;

  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = getDateKey(yesterdayDate);

  let streak = Number.parseInt(localStorage.getItem("game_streak") || "0", 10) || 0;
  streak = lastPlayed === yesterday ? streak + 1 : 1;

  localStorage.setItem("game_streak", String(streak));
  localStorage.setItem("game_last_played", today);
  updateGameHeader();
  if (streak % 7 === 0) addReward(50, 100);
}

function startGame(type) {
  clearGameTimers();
  currentGame.type = type;
  currentGame.currentIndex = 0;
  currentGame.locked = false;
  currentGame.timeLeft = type === "typing" ? 45 : 60;

  if (type === "daily") {
    currentGame.data = [...GAME_DATA.quiz].sort(() => 0.5 - Math.random()).slice(0, 3);
  } else {
    currentGame.data = GAME_DATA[type]
      ? [...GAME_DATA[type]].sort(() => 0.5 - Math.random())
      : [];
  }

  document.getElementById("game-modal").style.display = "flex";
  document.getElementById("game-title").textContent = getGameTitle(type);
  const feedback = document.getElementById("game-feedback");
  feedback.textContent = "";
  feedback.className = "game-feedback";

  renderGameQuestion();
  startTimer();
}

function closeGameModal() {
  clearGameTimers();
  currentGame.locked = false;
  document.getElementById("game-modal").style.display = "none";
  updateGameHeader();
}

function getGameTitle(type) {
  const titles = {
    quiz: "📝 Code Quiz",
    debug: "🐛 Debug Master",
    fill: "✏️ Fill the Code",
    typing: "⚡ Speed Typing",
    puzzle: "🧩 Code Puzzle",
    output: "🎯 Output Guess",
    daily: "🏆 Daily Challenge",
    flashcards: "🃏 Flashcards",
    multichoice: "✅ Multichoice",
    sql: "🗄️ SQL Master",
    css: "🎨 CSS Visualizer",
    algorithm: "🧠 Algo Arena",
    regex: "🧩 Regex Riddle",
    bug_buster: "🛠️ Bug Buster",
    react: "⚛️ React Reactor",
    node: "🐢 Node.js Ninja",
    python: "🐍 Python Pygmy",
  };
  return titles[type] || "Game";
}

function startTimer() {
  const timerEl = document.getElementById("game-timer");
  if (currentGame.type === "flashcards") {
    if (timerEl) timerEl.style.display = "none";
    return;
  }
  if (timerEl) {
    timerEl.style.display = "inline-block";
    timerEl.textContent = `${currentGame.timeLeft}s`;
  }
  currentGame.timer = setInterval(() => {
    currentGame.timeLeft = Math.max(0, currentGame.timeLeft - 1);
    if (timerEl) timerEl.textContent = `${currentGame.timeLeft}s`;
    if (currentGame.timeLeft <= 0) {
      clearGameTimers();
      const area = document.getElementById("game-area");
      if (area) {
        area.innerHTML = `<div style="text-align:center"><h2>Hết giờ! ⏰</h2><p style="margin:12px 0">Thử lại để cải thiện tốc độ nhé!</p><button type="button" class="btn-primary" id="game-timeout-close">Đóng</button></div>`;
        document.getElementById("game-timeout-close")?.addEventListener("click", closeGameModal);
      }
    }
  }, 1000);
}

function setGameFeedback(msg, kind = "") {
  const fb = document.getElementById("game-feedback");
  if (!fb) return;
  fb.textContent = msg;
  fb.className = `game-feedback ${kind}`.trim();
}

function addReward(coins, xp) {
  const currentCoins = Number.parseInt(localStorage.getItem("game_coins") || "0", 10) || 0;
  const currentXP = Number.parseInt(localStorage.getItem("game_xp") || "0", 10) || 0;
  localStorage.setItem("game_coins", String(currentCoins + coins));
  localStorage.setItem("game_xp", String(currentXP + xp));
  setGameFeedback(`+${coins} 🪙  +${xp} XP`, "success");
  updateGameHeader();
}

function scheduleNextQuestion(delayMs = 900) {
  clearTimeout(currentGame.pendingTimeout);
  currentGame.locked = true;
  currentGame.pendingTimeout = setTimeout(() => {
    updateStreak();
    currentGame.currentIndex += 1;
    currentGame.locked = false;
    setGameFeedback("");
    renderGameQuestion();
  }, delayMs);
}

function renderGameQuestion() {
  const container = document.getElementById("game-area");
  const data = currentGame.data[currentGame.currentIndex];
  if (!container) return;
  if (!data) {
    finishGame();
    return;
  }
  container.innerHTML = "";
  currentGame.locked = false;

  switch (currentGame.type) {
    case "quiz":
    case "output":
    case "daily":
    case "multichoice":
      renderQuiz(container, data);
      break;
    case "debug":
      renderDebug(container, data);
      break;
    case "fill":
      renderFill(container, data);
      break;
    case "typing":
      renderTyping(container, data);
      break;
    case "flashcards":
      renderFlashcard(container, data);
      break;
    case "puzzle":
      renderPuzzle(container, data);
      break;
    default:
      if (data.type === "fill") renderFill(container, data);
      else if (data.type === "debug") renderDebug(container, data);
      else if (data.type === "typing") renderTyping(container, data);
      else renderQuiz(container, data);
      break;
  }
}

function renderQuiz(container, data) {
  const qEl = document.createElement("h3");
  qEl.textContent = data.question || data.code;
  if (currentGame.type === "output") qEl.className = "code-block";

  const optsDiv = document.createElement("div");
  optsDiv.className = "options-grid";
  const isMulti = Array.isArray(data.correct);

  data.options.forEach((opt, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "game-option";
    btn.textContent = opt;
    btn.dataset.idx = String(idx);
    btn.addEventListener("click", () => {
      if (currentGame.locked) return;
      if (isMulti) {
        btn.classList.toggle("selected");
      } else {
        const all = optsDiv.querySelectorAll(".game-option");
        if (idx === data.correct) {
          btn.classList.add("correct");
          addReward(10, 15);
          scheduleNextQuestion(900);
        } else {
          btn.classList.add("wrong");
          all[data.correct]?.classList.add("correct");
          currentGame.timeLeft = Math.max(0, currentGame.timeLeft - 5);
          setGameFeedback("Sai rồi! Đáp án đúng đã được đánh dấu.", "error");
          scheduleNextQuestion(1600);
        }
      }
    });
    optsDiv.appendChild(btn);
  });

  container.append(qEl, optsDiv);

  if (isMulti) {
    const submitBtn = document.createElement("button");
    submitBtn.type = "button";
    submitBtn.className = "btn-primary";
    submitBtn.style.marginTop = "16px";
    submitBtn.textContent = "Gửi câu trả lời";
    submitBtn.addEventListener("click", () => {
      if (currentGame.locked) return;
      const selected = [...optsDiv.querySelectorAll(".game-option.selected")].map((el) =>
        Number.parseInt(el.dataset.idx, 10)
      );
      const isCorrect =
        selected.length === data.correct.length &&
        selected.every((v) => data.correct.includes(v));
      optsDiv.querySelectorAll(".game-option").forEach((el) => {
        const i = Number.parseInt(el.dataset.idx, 10);
        if (data.correct.includes(i)) el.classList.add("correct");
        else if (el.classList.contains("selected")) el.classList.add("wrong");
      });
      if (isCorrect) {
        addReward(15, 20);
        scheduleNextQuestion(900);
      } else {
        currentGame.timeLeft = Math.max(0, currentGame.timeLeft - 10);
        setGameFeedback("Sai rồi! Đáp án đúng đã được đánh dấu.", "error");
        scheduleNextQuestion(1800);
      }
    });
    container.appendChild(submitBtn);
  }
}

function renderSafeHighlightedCode(code, target) {
  const escapedCode = escapeHtml(code);
  if (!target) return escapedCode;
  const escapedTarget = escapeHtml(target);
  const idx = escapedCode.indexOf(escapedTarget);
  if (idx === -1) return escapedCode;
  return (
    escapedCode.slice(0, idx) +
    `<span class="bug-highlight">${escapedTarget}</span>` +
    escapedCode.slice(idx + escapedTarget.length)
  );
}

function renderDebug(container, data) {
  const prompt = document.createElement("p");
  prompt.textContent = "Tìm và nhập phần sửa lỗi cho đoạn code (vùng được tô đỏ):";

  const codeBlock = document.createElement("div");
  codeBlock.className = "code-block";
  codeBlock.style.whiteSpace = "pre-wrap";
  codeBlock.innerHTML = renderSafeHighlightedCode(data.code, data.target);

  const input = document.createElement("input");
  input.type = "text";
  input.id = "debug-input";
  input.placeholder = "Nhập đáp án sửa lỗi...";
  input.style.cssText = "width:100%;padding:10px;margin:12px 0;border-radius:8px;border:1px solid var(--line);";

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "btn-primary";
  submitBtn.textContent = "Kiểm tra";

  const check = () => {
    if (currentGame.locked) return;
    const val = input.value.trim();
    if (!val) {
      setGameFeedback("Vui lòng nhập câu trả lời!", "error");
      input.focus();
      return;
    }
    if (val.toLowerCase() === String(data.answer).toLowerCase()) {
      input.style.borderColor = "#16a34a";
      addReward(15, 15);
      scheduleNextQuestion(900);
    } else {
      input.style.borderColor = "#dc2626";
      input.classList.add("shake");
      setGameFeedback("Sai rồi! Thử lại nhé.", "error");
      setTimeout(() => {
        input.classList.remove("shake");
        input.style.borderColor = "";
        input.focus();
      }, 450);
    }
  };

  submitBtn.addEventListener("click", check);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") check();
  });

  container.append(prompt, codeBlock, input, submitBtn);
  setTimeout(() => input.focus(), 50);
}

function renderFill(container, data) {
  const parts = String(data.code).split("__");
  const codeBlock = document.createElement("div");
  codeBlock.className = "code-block";
  codeBlock.style.whiteSpace = "pre-wrap";

  const before = document.createTextNode(parts[0] || "");
  const input = document.createElement("input");
  input.type = "text";
  input.className = "code-input";
  input.id = "fill-input";
  input.setAttribute("aria-label", "Điền phần code còn thiếu");
  const after = document.createTextNode(parts[1] || "");
  codeBlock.append(before, input, after);

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "btn-primary";
  submitBtn.style.marginTop = "14px";
  submitBtn.textContent = "Kiểm tra";

  const check = () => {
    if (currentGame.locked) return;
    const val = input.value.trim();
    if (!val) {
      setGameFeedback("Vui lòng nhập câu trả lời!", "error");
      input.focus();
      return;
    }
    if (val.toLowerCase() === String(data.answer).toLowerCase()) {
      input.style.borderColor = "#16a34a";
      addReward(10, 10);
      scheduleNextQuestion(900);
    } else {
      input.style.borderColor = "#dc2626";
      input.classList.add("shake");
      setGameFeedback("Sai rồi! Thử lại nhé.", "error");
      setTimeout(() => {
        input.classList.remove("shake");
        input.style.borderColor = "";
        input.focus();
      }, 450);
    }
  };

  submitBtn.addEventListener("click", check);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") check();
  });

  container.append(codeBlock, submitBtn);
  setTimeout(() => input.focus(), 50);
}

function renderTyping(container, data) {
  const target = document.createElement("div");
  target.className = "typing-area";
  target.innerHTML = data
    .split("")
    .map((ch) => `<span class="typing-char">${escapeHtml(ch)}</span>`)
    .join("");

  const input = document.createElement("textarea");
  input.id = "typing-input";
  input.style.cssText = "opacity:0;position:absolute;pointer-events:none;";
  input.setAttribute("aria-label", "Ô nhập Speed Typing");

  const hint = document.createElement("div");
  hint.style.cssText = "margin-top:16px;text-align:center;color:var(--muted);";
  hint.textContent = "Nhấp vào khung code hoặc gõ phím để bắt đầu...";

  target.addEventListener("click", () => input.focus());
  container.append(target, input, hint);
  setTimeout(() => input.focus(), 50);

  const spans = target.querySelectorAll(".typing-char");
  input.addEventListener("input", () => {
    if (currentGame.locked) return;
    const val = input.value;
    let correctCount = 0;
    spans.forEach((span, idx) => {
      const ch = val[idx];
      if (ch == null) {
        span.className = "typing-char" + (idx === val.length ? " current" : "");
      } else if (ch === data[idx]) {
        span.className = "typing-char correct";
        correctCount += 1;
      } else {
        span.className = "typing-char wrong";
      }
    });
    if (correctCount === data.length) {
      addReward(20, 20);
      scheduleNextQuestion(500);
    }
  });
}

function renderFlashcard(container, data) {
  container.innerHTML = `
    <div class="flashcard-container" role="button" tabindex="0" aria-label="Nhấp để lật thẻ">
      <div class="flashcard">
        <div class="flashcard-front">${escapeHtml(data.term)}</div>
        <div class="flashcard-back">${escapeHtml(data.desc)}</div>
      </div>
    </div>
    <div class="flashcard-actions">
      <button type="button" class="btn-secondary" id="flashcard-next-btn">Tiếp theo →</button>
    </div>
  `;
  const cardWrap = container.querySelector(".flashcard-container");
  const card = container.querySelector(".flashcard");
  const flip = () => card?.classList.toggle("flipped");
  cardWrap?.addEventListener("click", flip);
  cardWrap?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      flip();
    }
  });
  container.querySelector("#flashcard-next-btn")?.addEventListener("click", () => {
    addReward(5, 5);
    scheduleNextQuestion(200);
  });
}

function renderPuzzle(container, data) {
  currentGame.puzzleProgress = 0;
  const shuffled = [...data.lines].sort(() => 0.5 - Math.random());

  const prompt = document.createElement("p");
  prompt.textContent = "Chọn các dòng code theo đúng thứ tự:";
  const list = document.createElement("div");
  list.className = "puzzle-container";

  shuffled.forEach((line) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "puzzle-line";
    btn.textContent = line;
    btn.addEventListener("click", () => {
      if (currentGame.locked) return;
      if (line === data.lines[currentGame.puzzleProgress]) {
        btn.style.display = "none";
        currentGame.puzzleProgress += 1;
        if (currentGame.puzzleProgress === data.lines.length) {
          addReward(15, 25);
          scheduleNextQuestion(900);
        }
      } else {
        setGameFeedback("Sai thứ tự! Đang xáo trộn lại...", "error");
        currentGame.locked = true;
        currentGame.pendingTimeout = setTimeout(() => {
          currentGame.locked = false;
          setGameFeedback("");
          renderPuzzle(container, data);
        }, 1200);
      }
    });
    list.appendChild(btn);
  });

  container.innerHTML = "";
  container.append(prompt, list);
}

function finishGame() {
  clearGameTimers();
  const container = document.getElementById("game-area");
  if (!container) return;
  container.innerHTML = `
    <div style="text-align:center;padding:20px 0;">
      <h2>🎉 Hoàn thành!</h2>
      <p style="margin:12px 0;color:var(--muted);">Bạn đã nhận được thêm Coins &amp; XP.</p>
      <button type="button" class="btn-primary" id="game-finish-close">Đóng</button>
    </div>
  `;
  container.querySelector("#game-finish-close")?.addEventListener("click", closeGameModal);
}

// --- GEMINI AI CHAT (WITH REAL ABORTCONTROLLER & SAFE MARKDOWN) ---

function parseMarkdown(text) {
  const codeBlocks = [];
  let safe = String(text || "").replace(/```([\s\S]*?)```/g, (_m, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${escapeHtml(code.trim())}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });

  safe = escapeHtml(safe)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\n/g, "<br>");

  codeBlocks.forEach((html, idx) => {
    safe = safe.replace(`@@CODEBLOCK_${idx}@@`, html);
  });
  return safe;
}

function setupGeminiChat() {
  const openBtn = document.getElementById("open-chat-btn");
  const closeBtn = document.getElementById("close-chat");
  const widget = document.getElementById("gemini-chat-widget");
  const sendBtn = document.getElementById("send-btn");
  const cancelBtn = document.getElementById("cancel-btn");
  const input = document.getElementById("chat-input");
  const messagesContainer = document.getElementById("chat-messages");
  if (!widget || !messagesContainer) return;

  let currentAbortController = null;
  let isProcessing = false;

  openBtn?.addEventListener("click", () => {
    widget.classList.add("active");
    input?.focus();
  });
  closeBtn?.addEventListener("click", () => widget.classList.remove("active"));

  function setProcessingState(processing) {
    isProcessing = processing;
    if (sendBtn) sendBtn.style.display = processing ? "none" : "flex";
    cancelBtn?.classList.toggle("visible", processing);
    if (input) input.disabled = processing;
    if (!processing) input?.focus();
  }

  function addMessage(text, type) {
    const msgDiv = document.createElement("div");
    msgDiv.className = `message ${type}`;
    if (type === "ai") msgDiv.innerHTML = parseMarkdown(text);
    else msgDiv.textContent = text;
    messagesContainer.appendChild(msgDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
    return msgDiv;
  }

  cancelBtn?.addEventListener("click", () => {
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
      setProcessingState(false);
      addMessage("🛑 Đã hủy yêu cầu.", "system");
    }
  });

  async function handleSend() {
    const text = input?.value.trim();
    if (!text || isProcessing) return;
    input.value = "";
    addMessage(text, "human");

    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      addMessage(
        "ℹ️ Hiện đang chạy ở chế độ Offline (chưa cấu hình Backend). Vào mục Cài đặt để nhập địa chỉ server (ví dụ http://localhost:5000) và đăng nhập trước khi trò chuyện với Gemini AI.",
        "system"
      );
      return;
    }

    const token = localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
    if (!token) {
      addMessage(
        "🔒 Vui lòng đăng nhập ở mục Tài khoản để sử dụng trợ lý Gemini AI.",
        "system"
      );
      return;
    }

    const loadingMsg = addMessage("Gemini đang suy nghĩ...", "system loading");
    setProcessingState(true);
    currentAbortController = new AbortController();

    try {
      const response = await fetch(`${apiBase}/api/gemini/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ prompt: text }),
        signal: currentAbortController.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || `Lỗi server (${response.status})`);
      }

      const reply = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!reply) throw new Error("Phản hồi từ server không đúng định dạng.");
      loadingMsg.remove();
      addMessage(reply, "ai");
    } catch (error) {
      loadingMsg.remove();
      if (error.name !== "AbortError") {
        addMessage(`❌ ${error.message || "Không thể kết nối đến server AI."}`, "system");
      }
    } finally {
      currentAbortController = null;
      setProcessingState(false);
    }
  }

  sendBtn?.addEventListener("click", handleSend);
  input?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !isProcessing) handleSend();
  });
}

// --- LOCAL VIDEO UPLOAD (INDEXEDDB + PROPER BLOB CLEANUP) ---

function initCreateVideo() {
  const uploadArea = document.getElementById("upload-area");
  const videoFile = document.getElementById("video-file");
  if (!uploadArea || !videoFile) return;

  uploadArea.addEventListener("dragover", (e) => {
    e.preventDefault();
    uploadArea.classList.add("is-dragging");
  });
  uploadArea.addEventListener("dragleave", () => uploadArea.classList.remove("is-dragging"));
  uploadArea.addEventListener("drop", (e) => {
    e.preventDefault();
    uploadArea.classList.remove("is-dragging");
    if (e.dataTransfer.files.length > 0) handleVideoFile(e.dataTransfer.files[0]);
  });

  uploadArea.addEventListener("click", (e) => {
    if (e.target.closest("video")) return;
    videoFile.click();
  });
  uploadArea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      videoFile.click();
    }
  });
  videoFile.addEventListener("change", (e) => {
    if (e.target.files.length > 0) handleVideoFile(e.target.files[0]);
  });

  document.getElementById("preview-btn")?.addEventListener("click", previewVideo);
  document.getElementById("publish-btn")?.addEventListener("click", publishVideoLocally);
  document.getElementById("refresh-my-videos")?.addEventListener("click", loadMyVideos);
}

function handleVideoFile(file) {
  const status = document.getElementById("upload-status");
  const allowedExtensions = ["mp4", "webm", "ogg"];
  const allowedMimeTypes = ["video/mp4", "video/webm", "video/ogg"];
  const ext = file?.name?.split(".").pop()?.toLowerCase() || "";
  const isValid =
    file &&
    allowedExtensions.includes(ext) &&
    (allowedMimeTypes.includes(file.type) || file.type === "");

  if (!isValid) {
    if (status) status.textContent = "Vui lòng chọn tệp video hợp lệ (MP4, WebM hoặc Ogg).";
    showToast("Định dạng file không được hỗ trợ.", "error");
    return;
  }

  selectedLocalVideo = file;
  const uploadArea = document.getElementById("upload-area");
  uploadArea.classList.add("has-file");
  uploadArea.querySelector("p").textContent = `Đã chọn: ${file.name}`;
  uploadArea.querySelector("small").textContent = `${formatFileSize(file.size)} · sẽ lưu trên thiết bị`;
  if (status) status.textContent = "Video đã sẵn sàng. Nhập tiêu đề và nhấn Lưu video!";
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function previewVideo() {
  if (!selectedLocalVideo) {
    showToast("Vui lòng chọn file video trước!", "warning");
    return;
  }
  if (currentPreviewBlobUrl) {
    URL.revokeObjectURL(currentPreviewBlobUrl);
    currentPreviewBlobUrl = null;
  }
  currentPreviewBlobUrl = URL.createObjectURL(selectedLocalVideo);
  const preview = document.createElement("video");
  preview.controls = true;
  preview.src = currentPreviewBlobUrl;
  preview.className = "local-video-preview";
  preview.addEventListener("click", (e) => e.stopPropagation());
  document.querySelector(".local-video-preview")?.remove();
  document.getElementById("upload-area")?.appendChild(preview);
}

async function publishVideoLocally() {
  const title = (document.getElementById("video-title")?.value || "").trim();
  const description = (document.getElementById("video-description")?.value || "").trim();
  const publishBtn = document.getElementById("publish-btn");
  const status = document.getElementById("upload-status");

  if (!selectedLocalVideo) {
    showToast("Vui lòng chọn file video!", "warning");
    return;
  }
  if (!title) {
    showToast("Vui lòng nhập tiêu đề video!", "warning");
    return;
  }

  const progressContainer = document.getElementById("upload-progress-container");
  const progressFill = document.getElementById("upload-progress-fill");
  const progressText = document.getElementById("upload-progress-text");
  const progressPercent = document.getElementById("upload-progress-percent");
  if (progressContainer) progressContainer.style.display = "block";
  publishBtn.disabled = true;

  try {
    const video = {
      id: `${Date.now()}-${globalThis.crypto?.randomUUID?.() || Math.random().toString(16).slice(2)}`,
      title,
      description,
      name: selectedLocalVideo.name,
      size: selectedLocalVideo.size,
      type: selectedLocalVideo.type,
      blob: selectedLocalVideo,
      createdAt: new Date().toISOString(),
    };
    await saveLocalVideo(video);
    if (status) status.textContent = "✅ Đã lưu video trên thiết bị!";
    if (progressText) progressText.textContent = "Lưu hoàn tất!";
    if (progressPercent) progressPercent.textContent = "100%";
    if (progressFill) {
      progressFill.style.width = "100%";
      progressFill.classList.add("success");
    }
    showToast("Đã lưu video trên thiết bị!", "success");
    await renderLocalVideo(video);
    await loadMyVideos();
    setTimeout(resetUploadForm, 1200);
  } catch (error) {
    if (status) status.textContent = `❌ Không thể lưu video: ${error.message}`;
    showToast("Không thể lưu video cục bộ.", "error");
  } finally {
    publishBtn.disabled = false;
  }
}

function resetUploadForm() {
  const uploadArea = document.getElementById("upload-area");
  const videoFile = document.getElementById("video-file");
  if (currentPreviewBlobUrl) {
    URL.revokeObjectURL(currentPreviewBlobUrl);
    currentPreviewBlobUrl = null;
  }
  document.getElementById("video-title").value = "";
  document.getElementById("video-description").value = "";
  uploadArea.querySelector("p").textContent = "Kéo thả video vào đây hoặc nhấp để chọn";
  uploadArea.querySelector("small").textContent = "MP4, WebM hoặc Ogg · Lưu cục bộ trên thiết bị";
  uploadArea.querySelector(".local-video-preview")?.remove();
  if (videoFile) videoFile.value = "";
  uploadArea.classList.remove("has-file");
  document.getElementById("upload-status").textContent = "";
  const pc = document.getElementById("upload-progress-container");
  if (pc) pc.style.display = "none";
  const pf = document.getElementById("upload-progress-fill");
  if (pf) {
    pf.style.width = "0%";
    pf.classList.remove("success", "error");
  }
  selectedLocalVideo = null;
}

function openLocalVideoDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LOCAL_VIDEO_DB, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(LOCAL_VIDEO_STORE)) {
        request.result.createObjectStore(LOCAL_VIDEO_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveLocalVideo(video) {
  const db = await openLocalVideoDb();
  await new Promise((resolve, reject) => {
    const req = db.transaction(LOCAL_VIDEO_STORE, "readwrite").objectStore(LOCAL_VIDEO_STORE).put(video);
    req.onsuccess = resolve;
    req.onerror = () => reject(req.error);
  });
  db.close();
}

async function getLocalVideos() {
  const db = await openLocalVideoDb();
  const videos = await new Promise((resolve, reject) => {
    const req = db.transaction(LOCAL_VIDEO_STORE).objectStore(LOCAL_VIDEO_STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return videos;
}

async function deleteLocalVideo(id) {
  const db = await openLocalVideoDb();
  await new Promise((resolve, reject) => {
    const req = db.transaction(LOCAL_VIDEO_STORE, "readwrite").objectStore(LOCAL_VIDEO_STORE).delete(id);
    req.onsuccess = resolve;
    req.onerror = () => reject(req.error);
  });
  db.close();
}

async function loadLocalVideos() {
  try {
    const videos = await getLocalVideos();
    for (const video of videos) await renderLocalVideo(video);
  } catch (error) {
    console.warn("Offline video storage unavailable:", error);
  }
}

async function loadMyVideos() {
  const container = document.getElementById("my-videos-content");
  if (!container) return;

  // Revoke previous Blob URLs created inside my-videos container to prevent memory leaks
  container.querySelectorAll("video").forEach((v) => {
    if (v.src?.startsWith("blob:")) {
      URL.revokeObjectURL(v.src);
      localBlobUrls.delete(v.src);
    }
  });

  try {
    const videos = await getLocalVideos();
    container.innerHTML = "";
    if (videos.length === 0) {
      container.innerHTML = `<p class="empty-state">📹 Chưa có video nào được lưu. Hãy vào "Tạo Video" để bắt đầu!</p>`;
      return;
    }
    for (const video of videos) await renderLocalVideo(video, container);
  } catch (error) {
    container.innerHTML = `<p class="empty-state">❌ Không thể tải video cục bộ: ${escapeHtml(error.message)}</p>`;
  }
}

async function renderLocalVideo(video, container) {
  const grid = container || document.getElementById("home-video-grid");
  if (!grid || grid.querySelector(`[data-local-video-id="${CSS.escape(video.id)}"]`)) return;
  const url = URL.createObjectURL(video.blob);
  localBlobUrls.add(url);
  const card = document.createElement("article");
  card.className = "video-card local-video-card";
  card.dataset.localVideoId = video.id;
  card.dataset.description = video.description || "";
  card.innerHTML = `
    <div class="video-thumbnail">
      <video data-video-id="${escapeHtml(video.id)}" src="${url}" controls playsinline preload="metadata"></video>
    </div>
    <div class="video-info">
      <h3 class="video-title">${escapeHtml(video.title)}</h3>
      <p class="video-meta">Video trên thiết bị · Xem offline</p>
      <div class="local-video-actions">
        <button type="button" class="btn-secondary local-video-play">
          <span class="material-icons" aria-hidden="true">play_arrow</span> Xem
        </button>
        <button type="button" class="btn-secondary local-video-delete">
          <span class="material-icons" aria-hidden="true">delete</span> Xóa
        </button>
      </div>
    </div>
  `;
  grid.prepend(card);
}

function setupLocalVideoActions() {
  document.addEventListener("click", async (event) => {
    const playButton = event.target.closest(".local-video-play");
    if (playButton) {
      const card = playButton.closest(".local-video-card");
      const video = card?.querySelector("video");
      if (card && video) {
        openWatchPage({
          id: card.dataset.localVideoId,
          title: card.querySelector(".video-title")?.textContent || "Video",
          meta: "Video trên thiết bị",
          description: card.dataset.description || "",
          embedUrl: video.src,
          isLocal: true,
        });
      }
      return;
    }

    const deleteButton = event.target.closest(".local-video-delete");
    if (!deleteButton) return;
    const card = deleteButton.closest(".local-video-card");
    const id = card?.dataset.localVideoId;
    if (!card || !id || !confirm("Xóa video này khỏi thiết bị?")) return;

    try {
      await deleteLocalVideo(id);
      document
        .querySelectorAll(`[data-local-video-id="${CSS.escape(id)}"]`)
        .forEach((videoCard) => {
          const video = videoCard.querySelector("video");
          if (video?.src?.startsWith("blob:")) {
            URL.revokeObjectURL(video.src);
            localBlobUrls.delete(video.src);
          }
          videoCard.remove();
        });
      showToast("Đã xóa video khỏi thiết bị.", "success");
    } catch {
      showToast("Không thể xóa video. Vui lòng thử lại.", "error");
    }
  });
}

// --- ACCOUNT (REAL BACKEND AUTH + GRACEFUL OFFLINE STATE) ---

function updateAccountView() {
  const banner = document.getElementById("auth-backend-banner");
  const profileSection = document.getElementById("profile-section");
  const loginSection = document.getElementById("login-section");
  const registerSection = document.getElementById("register-section");
  const apiBase = getApiBaseUrl();
  const user = getStoredValue(STORAGE_KEYS.AUTH_USER, null);
  const token = localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);

  if (banner) {
    banner.textContent = apiBase
      ? `Đã kết nối Backend: ${apiBase}`
      : "Chế độ Offline: để đăng nhập/đăng ký Cloud & dùng Gemini AI, hãy cấu hình địa chỉ Backend tại mục Cài đặt.";
  }

  if (token && user) {
    if (profileSection) profileSection.style.display = "block";
    if (loginSection) loginSection.style.display = "none";
    if (registerSection) registerSection.style.display = "none";
    const uEl = document.getElementById("profile-username");
    const eEl = document.getElementById("profile-email");
    if (uEl) uEl.textContent = `Người dùng: ${user.username || ""}`;
    if (eEl) eEl.textContent = `Email: ${user.email || ""}`;
  } else {
    if (profileSection) profileSection.style.display = "none";
    if (loginSection && registerSection && registerSection.style.display !== "block") {
      loginSection.style.display = "block";
    }
  }
}

function initAccount() {
  const loginSection = document.getElementById("login-section");
  const registerSection = document.getElementById("register-section");

  document.getElementById("go-to-register")?.addEventListener("click", (e) => {
    e.preventDefault();
    if (loginSection) loginSection.style.display = "none";
    if (registerSection) registerSection.style.display = "block";
  });

  document.getElementById("go-to-login")?.addEventListener("click", (e) => {
    e.preventDefault();
    if (registerSection) registerSection.style.display = "none";
    if (loginSection) loginSection.style.display = "block";
  });

  document.querySelector(".btn-google")?.addEventListener("click", () => {
    showToast("Đăng nhập bằng Google sẽ sớm ra mắt!", "info");
  });
  document.querySelector(".btn-facebook")?.addEventListener("click", () => {
    showToast("Đăng nhập bằng Facebook sẽ sớm ra mắt!", "info");
  });

  document.getElementById("logout-btn")?.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.AUTH_USER);
    updateAccountView();
    showToast("Đã đăng xuất.", "info");
  });

  document.getElementById("login-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      showToast("Vui lòng cấu hình địa chỉ Backend trong Cài đặt trước.", "warning");
      return;
    }
    const email = e.target.email.value.trim();
    const password = e.target.password.value;
    try {
      const res = await fetch(`${apiBase}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Đăng nhập thất bại");
      localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, data.token);
      setStoredJson(STORAGE_KEYS.AUTH_USER, data.user);
      e.target.reset();
      updateAccountView();
      showToast("Đăng nhập thành công!", "success");
    } catch (error) {
      showToast(error.message || "Không thể kết nối máy chủ.", "error");
    }
  });

  document.getElementById("register-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      showToast("Vui lòng cấu hình địa chỉ Backend trong Cài đặt trước.", "warning");
      return;
    }
    const username = e.target.username.value.trim();
    const email = e.target.email.value.trim();
    const password = e.target.password.value;
    const confirmPassword = e.target.confirmPassword.value;
    if (password !== confirmPassword) {
      showToast("Mật khẩu xác nhận không khớp!", "error");
      return;
    }
    try {
      const res = await fetch(`${apiBase}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Đăng ký thất bại");
      localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, data.token);
      setStoredJson(STORAGE_KEYS.AUTH_USER, data.user);
      e.target.reset();
      updateAccountView();
      showToast("Đăng ký tài khoản thành công!", "success");
    } catch (error) {
      showToast(error.message || "Không thể kết nối máy chủ.", "error");
    }
  });

  updateAccountView();
}
