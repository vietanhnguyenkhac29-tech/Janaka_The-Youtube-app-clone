const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { protect } = require("../middleware/auth");
const {
  uploadVideo,
  getVideos,
  getVideoById,
  deleteVideo,
  streamVideo,
} = require("../controllers/videoController");

const router = express.Router();

// Đảm bảo thư mục uploads tồn tại
const uploadsDir = path.join(__dirname, "..", "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const MIME_TO_EXT = {
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/ogg": ".ogg",
};
const ALLOWED_EXTENSIONS = new Set([".mp4", ".webm", ".ogg"]);
const MAX_UPLOAD_MB = Math.max(1, Number.parseInt(process.env.MAX_UPLOAD_MB || "200", 10) || 200);

/**
 * Cấu hình Multer an toàn:
 * - Giới hạn dung lượng file (mặc định 200MB, tùy biến qua MAX_UPLOAD_MB).
 * - Kiểm tra đồng thời MIME type AND extension hợp lệ (tránh giả mạo extension).
 * - Tên file dùng crypto.randomUUID(), extension lấy từ allowlist.
 */
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const safeExt = MIME_TO_EXT[file.mimetype] || ".mp4";
    cb(null, `video-${crypto.randomUUID()}${safeExt}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const extension = path.extname(file.originalname || "").toLowerCase();
  const mimeAllowed = Object.prototype.hasOwnProperty.call(MIME_TO_EXT, file.mimetype);
  const extAllowed = ALLOWED_EXTENSIONS.has(extension);

  if (mimeAllowed && extAllowed) {
    cb(null, true);
  } else {
    cb(new Error("Chỉ chấp nhận file video hợp lệ: MP4, WebM hoặc Ogg"), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_UPLOAD_MB * 1024 * 1024,
    files: 1,
  },
});

// Routes (đặt route tĩnh /stream trước route động /:id)

// GET  /api/videos                   - Danh sách video (có phân trang)
router.get("/", getVideos);

// GET  /api/videos/stream/:filename  - Stream video file an toàn
router.get("/stream/:filename", streamVideo);

// GET  /api/videos/:id               - Chi tiết 1 video
router.get("/:id", getVideoById);

// POST /api/videos/upload            - Upload video mới (yêu cầu đăng nhập)
router.post(
  "/upload",
  protect,
  (req, res, next) => {
    upload.single("video")(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        const msg =
          err.code === "LIMIT_FILE_SIZE"
            ? `File vượt quá giới hạn ${MAX_UPLOAD_MB}MB`
            : `Lỗi upload: ${err.message}`;
        return res.status(400).json({ success: false, message: msg });
      }
      if (err) {
        return res.status(400).json({ success: false, message: err.message });
      }
      return next();
    });
  },
  uploadVideo
);

// DELETE /api/videos/:id             - Xóa video (yêu cầu đăng nhập & đúng chủ sở hữu/admin)
router.delete("/:id", protect, deleteVideo);

module.exports = router;
