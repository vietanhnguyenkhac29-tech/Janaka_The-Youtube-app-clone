/**
 * YOUTUBE DATA API v3 INTEGRATION (Proxy-ready & Offline-first)
 * Uses configured backend URL; never hardcodes localhost when deployed statically.
 */

const JANAKA_API_STORAGE_KEY = "janaka_api_base_url";

function getJanakaApiBaseUrl() {
  const fromWindow =
    typeof window !== "undefined" && typeof window.JANAKA_CONFIG?.apiBaseUrl === "string"
      ? window.JANAKA_CONFIG.apiBaseUrl.trim()
      : typeof window !== "undefined" && typeof window.API_BASE_URL === "string"
      ? window.API_BASE_URL.trim()
      : "";
  if (fromWindow) return fromWindow.replace(/\/+$/, "");

  try {
    const saved = (localStorage.getItem(JANAKA_API_STORAGE_KEY) || "").trim();
    return saved ? saved.replace(/\/+$/, "") : "";
  } catch {
    return "";
  }
}

class YouTubeAPI {
  get BASE_URL() {
    const base = getJanakaApiBaseUrl();
    return base ? `${base}/api/youtube` : "";
  }

  isConfigured() {
    return Boolean(this.BASE_URL);
  }

  async _fetchJson(url) {
    if (!this.BASE_URL) {
      throw new Error("Backend API chưa được cấu hình");
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Server Error: ${response.status}`);
      }
      return await response.json();
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Fetch trending/popular videos
   */
  async getTrendingVideos(maxResults = 24, regionCode = "VN") {
    const url = `${this.BASE_URL}/trending?regionCode=${encodeURIComponent(
      regionCode
    )}&maxResults=${encodeURIComponent(maxResults)}`;
    const data = await this._fetchJson(url);
    return this.formatVideos(data.items);
  }

  /**
   * Search videos by query
   */
  async searchVideos(query, maxResults = 24) {
    const url = `${this.BASE_URL}/search?q=${encodeURIComponent(
      query
    )}&maxResults=${encodeURIComponent(maxResults)}`;
    const data = await this._fetchJson(url);
    const videoIds = (data.items || [])
      .map((item) => item.id?.videoId)
      .filter(Boolean)
      .join(",");
    if (!videoIds) return [];
    return await this.getVideoDetails(videoIds);
  }

  /**
   * Get video details with statistics
   */
  async getVideoDetails(videoIds) {
    const url = `${this.BASE_URL}/details?id=${encodeURIComponent(videoIds)}`;
    const data = await this._fetchJson(url);
    return this.formatVideos(data.items);
  }

  /**
   * Get videos by category
   */
  async getVideosByCategory(categoryId, maxResults = 24, regionCode = "VN") {
    const url = `${this.BASE_URL}/category?categoryId=${encodeURIComponent(
      categoryId
    )}&regionCode=${encodeURIComponent(regionCode)}&maxResults=${encodeURIComponent(
      maxResults
    )}`;
    const data = await this._fetchJson(url);
    return this.formatVideos(data.items);
  }

  /**
   * Format video data for display
   */
  formatVideos(items) {
    return (items || []).map((item) => ({
      id: item.id?.videoId || item.id,
      title: item.snippet?.title || "Video không có tiêu đề",
      channel: item.snippet?.channelTitle || "Janaka Video",
      thumbnail:
        item.snippet?.thumbnails?.medium?.url ||
        item.snippet?.thumbnails?.default?.url ||
        "",
      thumbnailHigh:
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        "",
      publishedAt: this.formatDate(item.snippet?.publishedAt),
      views: this.formatViews(item.statistics?.viewCount),
      duration: this.formatDuration(item.contentDetails?.duration),
      description: item.snippet?.description || "",
    }));
  }

  /**
   * Format view count
   */
  formatViews(count) {
    if (!count) return "0 lượt xem";
    const num = Number.parseInt(count, 10);
    if (!Number.isFinite(num)) return "0 lượt xem";
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M lượt xem`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K lượt xem`;
    return `${num} lượt xem`;
  }

  /**
   * Format duration from ISO 8601 (PT1H2M10S)
   */
  formatDuration(duration) {
    if (!duration) return "";
    const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return "";
    const hours = Number.parseInt(match[1] || "0", 10);
    const minutes = Number.parseInt(match[2] || "0", 10);
    const seconds = Number.parseInt(match[3] || "0", 10);
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
        .toString()
        .padStart(2, "0")}`;
    }
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  }

  /**
   * Format publish date
   */
  formatDate(dateString) {
    if (!dateString) return "";
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return "";
    const diffDays = Math.ceil(Math.abs(Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays < 1) return "Hôm nay";
    if (diffDays === 1) return "Hôm qua";
    if (diffDays < 7) return `${diffDays} ngày trước`;
    if (diffDays < 30) return `${Math.floor(diffDays / 7)} tuần trước`;
    if (diffDays < 365) return `${Math.floor(diffDays / 30)} tháng trước`;
    return `${Math.floor(diffDays / 365)} năm trước`;
  }
}

window.getJanakaApiBaseUrl = getJanakaApiBaseUrl;
window.JANAKA_API_STORAGE_KEY = JANAKA_API_STORAGE_KEY;
