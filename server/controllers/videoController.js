const Video = require("../models/Video");
const path = require("path");
const fs = require("fs");

const UPLOADS_DIR = path.resolve(__dirname, "..", "uploads");
const MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "video/ogg",
};

const resolveSafeUploadPath = (filename) => {
  if (typeof filename !== "string" || !/^video-[a-zA-Z0-9-]+\.(mp4|webm|ogg)$/.test(filename)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
};

/**
 * @desc    Upload video lên server
 * @route   POST /api/videos/upload
 * @access  Private
 */
const uploadVideo = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Vui lòng chọn file video để upload" });
    }

    const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
    const description = typeof req.body.description === "string" ? req.body.description.trim() : "";

    if (!title) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ success: false, message: "Tiêu đề video là bắt buộc" });
    }

    const mimetype = MIME_BY_EXT[path.extname(req.file.filename).toLowerCase()] || "video/mp4";

    const video = await Video.create({
      title: title.slice(0, 200),
      description: description.slice(0, 2000),
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimetype,
      size: req.file.size,
      path: req.file.filename,
      owner: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Upload video thành công!",
      video,
    });
  } catch (error) {
    if (req.file) {
      fs.unlink(req.file.path, () => {});
    }
    console.error("Upload video error:", error.message);
    return res.status(500).json({ success: false, message: "Lỗi server khi upload video" });
  }
};

/**
 * @desc    Lấy danh sách tất cả video
 * @route   GET /api/videos
 * @access  Public
 */
const getVideos = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const [videos, total] = await Promise.all([
      Video.find()
        .populate("owner", "username avatar")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Video.countDocuments(),
    ]);

    return res.json({
      success: true,
      videos,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Get videos error:", error.message);
    return res.status(500).json({ success: false, message: "Lỗi server khi tải danh sách video" });
  }
};

/**
 * @desc    Lấy thông tin 1 video
 * @route   GET /api/videos/:id
 * @access  Public
 */
const getVideoById = async (req, res) => {
  try {
    const video = await Video.findById(req.params.id).populate("owner", "username avatar");
    if (!video) {
      return res.status(404).json({ success: false, message: "Không tìm thấy video" });
    }
    return res.json({ success: true, video });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({ success: false, message: "ID video không hợp lệ" });
    }
    console.error("Get video error:", error.message);
    return res.status(500).json({ success: false, message: "Lỗi server khi tải video" });
  }
};

/**
 * @desc    Xóa video (chỉ chủ sở hữu hoặc admin)
 * @route   DELETE /api/videos/:id
 * @access  Private
 */
const deleteVideo = async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) {
      return res.status(404).json({ success: false, message: "Không tìm thấy video" });
    }

    const isOwner = video.owner && video.owner.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: "Bạn không có quyền xóa video này" });
    }

    const filePath = resolveSafeUploadPath(video.path);
    if (filePath) {
      fs.unlink(filePath, (err) => {
        if (err && err.code !== "ENOENT") {
          console.warn("Không thể xóa file video:", err.message);
        }
      });
    }

    await Video.findByIdAndDelete(req.params.id);

    return res.json({ success: true, message: "Đã xóa video thành công" });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({ success: false, message: "ID video không hợp lệ" });
    }
    console.error("Delete video error:", error.message);
    return res.status(500).json({ success: false, message: "Lỗi server khi xóa video" });
  }
};

/**
 * @desc    Stream video file (hỗ trợ HTTP Range)
 * @route   GET /api/videos/stream/:filename
 * @access  Public
 */
const streamVideo = (req, res) => {
  const filePath = resolveSafeUploadPath(req.params.filename);
  if (!filePath) {
    return res.status(400).json({ success: false, message: "Tên file không hợp lệ" });
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      return res.status(404).json({ success: false, message: "Không tìm thấy file video" });
    }

    const fileSize = stat.size;
    const range = req.headers.range;
    const contentType = MIME_BY_EXT[path.extname(filePath).toLowerCase()] || "video/mp4";

    const pipeStream = (options) => {
      const stream = fs.createReadStream(filePath, options);
      stream.on("error", (streamErr) => {
        console.error("Video stream error:", streamErr.message);
        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.destroy(streamErr);
        }
      });
      stream.pipe(res);
    };

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) {
        return res.status(416).set("Content-Range", `bytes */${fileSize}`).end();
      }

      let start = match[1] ? Number.parseInt(match[1], 10) : 0;
      let end = match[2] ? Number.parseInt(match[2], 10) : fileSize - 1;
      if (!match[1]) {
        const suffixLength = Number.parseInt(match[2], 10);
        start = Math.max(fileSize - suffixLength, 0);
        end = fileSize - 1;
      }
      if (start >= fileSize || start > end || end < 0) {
        return res.status(416).set("Content-Range", `bytes */${fileSize}`).end();
      }
      end = Math.min(end, fileSize - 1);
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      });

      return pipeStream({ start, end });
    }

    res.writeHead(200, {
      "Accept-Ranges": "bytes",
      "Content-Length": fileSize,
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    });

    return pipeStream();
  });
};

module.exports = {
  uploadVideo,
  getVideos,
  getVideoById,
  deleteVideo,
  streamVideo,
};
