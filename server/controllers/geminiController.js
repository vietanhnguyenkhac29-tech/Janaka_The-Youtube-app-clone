const axios = require("axios");

// @desc    Chat with Gemini AI
// @route   POST /api/gemini/chat
// @access  Private
exports.chatWithGemini = async (req, res) => {
  try {
    const prompt = typeof req.body.prompt === "string" ? req.body.prompt.trim() : "";
    const API_KEY = process.env.GEMINI_API_KEY;
    const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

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

    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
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
