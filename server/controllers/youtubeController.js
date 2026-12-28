const axios = require("axios");

const CACHE_TTL_MS = 5 * 60 * 1000;
const responseCache = new Map();

const getCached = (key) => {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return entry.data;
};

const setCached = (key, data) => {
  if (responseCache.size > 200) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
};

const getApiKey = () => {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    const error = new Error("Server missing API Key");
    error.statusCode = 500;
    throw error;
  }
  return apiKey;
};

const getMaxResults = (value) => {
  const maxResults = Number.parseInt(value, 10);
  return Number.isInteger(maxResults)
    ? Math.min(Math.max(maxResults, 1), 50)
    : 24;
};

const fetchYouTube = async (cacheKey, url, res) => {
  const cached = getCached(cacheKey);
  if (cached) return res.status(200).json(cached);

  const response = await axios.get(url, { timeout: 10000 });
  setCached(cacheKey, response.data);
  return res.status(200).json(response.data);
};

// @desc    Get Trending Videos
// @route   GET /api/youtube/trending
// @access  Public
exports.getTrendingVideos = async (req, res) => {
  try {
    const regionCode = String(req.query.regionCode || "VN").trim().toUpperCase();
    const maxResults = getMaxResults(req.query.maxResults);
    if (!/^[A-Z]{2}$/.test(regionCode)) {
      return res.status(400).json({ success: false, message: "regionCode không hợp lệ" });
    }
    const API_KEY = getApiKey();
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&chart=mostPopular&regionCode=${regionCode}&maxResults=${maxResults}&key=${API_KEY}`;
    return await fetchYouTube(`trending:${regionCode}:${maxResults}`, url, res);
  } catch (error) {
    console.error("YouTube Trending Error:", error.response?.status || error.message);
    return res.status(error.statusCode || 502).json({
      success: false,
      message: "Không thể tải video thịnh hành từ YouTube lúc này.",
    });
  }
};

// @desc    Search Videos
// @route   GET /api/youtube/search
// @access  Public
exports.searchVideos = async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    const maxResults = getMaxResults(req.query.maxResults);

    if (!q || q.length > 150) {
      return res
        .status(400)
        .json({ success: false, message: "Từ khóa tìm kiếm không hợp lệ" });
    }
    const API_KEY = getApiKey();
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&q=${encodeURIComponent(
      q
    )}&maxResults=${maxResults}&key=${API_KEY}`;
    return await fetchYouTube(`search:${q.toLowerCase()}:${maxResults}`, url, res);
  } catch (error) {
    console.error("YouTube Search Error:", error.response?.status || error.message);
    return res.status(error.statusCode || 502).json({
      success: false,
      message: "Không thể tìm kiếm video trên YouTube lúc này.",
    });
  }
};

// @desc    Get Videos by Category
// @route   GET /api/youtube/category
// @access  Public
exports.getVideosByCategory = async (req, res) => {
  try {
    const categoryId = String(req.query.categoryId || "").trim();
    const regionCode = String(req.query.regionCode || "VN").trim().toUpperCase();
    const maxResults = getMaxResults(req.query.maxResults);
    if (!/^\d+$/.test(categoryId) || !/^[A-Z]{2}$/.test(regionCode)) {
      return res.status(400).json({ success: false, message: "Tham số danh mục không hợp lệ" });
    }
    const API_KEY = getApiKey();
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&chart=mostPopular&videoCategoryId=${categoryId}&regionCode=${regionCode}&maxResults=${maxResults}&key=${API_KEY}`;
    return await fetchYouTube(`cat:${categoryId}:${regionCode}:${maxResults}`, url, res);
  } catch (error) {
    console.error("YouTube Category Error:", error.response?.status || error.message);
    return res.status(error.statusCode || 502).json({
      success: false,
      message: "Không thể tải danh mục video lúc này.",
    });
  }
};

// @desc    Get Video Details
// @route   GET /api/youtube/details
// @access  Public
exports.getVideoDetails = async (req, res) => {
  try {
    const id = String(req.query.id || "")
      .split(",")
      .map((value) => value.trim())
      .filter((value) => /^[a-zA-Z0-9_-]{1,20}$/.test(value))
      .slice(0, 50)
      .join(",");
    if (!id) {
      return res.status(400).json({ success: false, message: "Thiếu danh sách video hợp lệ" });
    }
    const API_KEY = getApiKey();
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${id}&key=${API_KEY}`;
    return await fetchYouTube(`details:${id}`, url, res);
  } catch (error) {
    console.error("YouTube Details Error:", error.response?.status || error.message);
    return res.status(error.statusCode || 502).json({
      success: false,
      message: "Không thể tải chi tiết video lúc này.",
    });
  }
};
