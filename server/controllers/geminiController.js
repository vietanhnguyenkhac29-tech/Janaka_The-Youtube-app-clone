const axios = require("axios");

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const ALLOWED_MODEL_PATTERN = /^[a-z0-9][a-z0-9.-]{2,63}$/i;
const MAX_HISTORY_TURNS = 16;

const SYSTEM_PROMPT = [
  "Bạn là Janaka AI — trợ lý học lập trình tiếng Việt thân thiện, ngắn gọn và chính xác trên nền tảng Janaka Video.",
  "Nguyên tắc trả lời:",
  "- Luôn ưu tiên tiếng Việt rõ ràng, dễ hiểu cho người mới và sinh viên IT.",
  "- Khi giải thích kỹ thuật, kèm ví dụ code ngắn gọn trong block Markdown (```ngôn_ngữ).",
  "- Nếu người dùng có ngữ cảnh bài giảng hoặc cuốn sách đang xem, hãy bám sát chủ đề đó.",
  "- Chia nhỏ thành các ý dễ đọc; tránh lan man; không tiết lộ thông tin bí mật hoặc khóa API.",
].join("\n");

function sanitizeHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  const normalized = [];
  for (const item of rawHistory.slice(-MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== "object") continue;
    const role = item.role === "model" ? "model" : item.role === "user" ? "user" : null;
    const text = typeof item.text === "string" ? item.text.trim() : "";
    if (!role || !text) continue;
    normalized.push({
      role,
      parts: [{ text: text.slice(0, 2500) }],
    });
  }
  return normalized;
}

// @desc    Chat with Gemini AI (multi-turn + coding assistant persona)
// @route   POST /api/gemini/chat
// @access  Private
exports.chatWithGemini = async (req, res) => {
  try {
    const prompt = typeof req.body.prompt === "string" ? req.body.prompt.trim() : "";
    const context = typeof req.body.context === "string" ? req.body.context.trim().slice(0, 300) : "";
    const history = sanitizeHistory(req.body.history);

    const API_KEY = process.env.GEMINI_API_KEY;
    const requestedModel = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
    const MODEL = ALLOWED_MODEL_PATTERN.test(requestedModel) ? requestedModel : DEFAULT_MODEL;

    if (!prompt || prompt.length > 4000) {
      return res.status(400).json({
        success: false,
        message: "Prompt phải có từ 1 đến 4000 ký tự",
      });
    }

    if (!API_KEY) {
      return res
        .status(500)
        .json({ success: false, message: "Thiếu Gemini API Key trên server" });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      MODEL
    )}:generateContent`;

    const userText = context
      ? `[Ngữ cảnh đang học: ${context}]\n\n${prompt}`
      : prompt;

    const payload = {
      system_instruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents: [
        ...history,
        { role: "user", parts: [{ text: userText }] },
      ],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1024,
      },
    };

    const response = await axios.post(url, payload, {
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": API_KEY,
      },
      timeout: 25000,
    });

    return res.status(200).json(response.data);
  } catch (error) {
    console.error("Gemini API Error:", error.response?.status || error.message);
    const status = error.response?.status || 500;
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      success: false,
      message: "Không thể nhận phản hồi từ Gemini AI lúc này.",
    });
  }
};
