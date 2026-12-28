const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const connectDB = require("./config/db");

// Load env vars
dotenv.config();

// Connect to Database
connectDB();

const app = express();
app.disable("x-powered-by");

// Lightweight security headers (no extra dependency required)
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
});

// Simple in-memory rate limiter factory
const createRateLimiter = ({ windowMs, max, message }) => {
  const hits = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs);
  if (typeof cleanup.unref === "function") cleanup.unref();

  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      return res.status(429).json({ success: false, message });
    }
    return next();
  };
};

// CORS
const allowedOrigins = (
  process.env.ALLOWED_ORIGINS || "http://localhost:5500,http://127.0.0.1:5500,http://localhost:4173,http://127.0.0.1:4173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      const err = new Error("Origin is not allowed");
      err.statusCode = 403;
      return callback(err);
    },
  })
);
app.use(express.json({ limit: "64kb" }));

// Health check
app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "Janaka Video API" });
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Rate-limited Routes (note: raw /uploads static mount removed for security; use /api/videos/stream/:filename)
const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: "Quá nhiều yêu cầu đăng nhập/đăng ký, vui lòng thử lại sau.",
});
const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: "Quá nhiều yêu cầu API, vui lòng chậm lại.",
});
const aiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: "Bạn đã gửi quá nhiều câu hỏi AI trong 1 phút.",
});

app.use("/api/auth", authLimiter, require("./routes/auth"));
app.use("/api/youtube", apiLimiter, require("./routes/youtube"));
app.use("/api/gemini", aiLimiter, require("./routes/gemini"));
app.use("/api/videos", apiLimiter, require("./routes/video"));

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ success: false, message: "Endpoint không tồn tại" });
});

// Centralized error handler (clean JSON, handles CORS errors)
app.use((err, _req, res, _next) => {
  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error("Unhandled server error:", err.message);
  }
  res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 ? "Lỗi hệ thống nội bộ" : err.message,
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
