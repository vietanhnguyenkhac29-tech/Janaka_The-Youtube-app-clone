# Janaka Video Backend Server

Đây là backend server cho dự án Janaka Video, đảm nhiệm việc bảo mật API Key và xác thực người dùng.

## 1. Cài đặt

1.  Cài đặt Node.js bản LTS (bao gồm npm) từ https://nodejs.org/. Nếu terminal đã mở trước khi cài, hãy đóng và mở lại terminal hoặc VS Code để cập nhật PATH.
2.  Mở terminal tại thư mục gốc của dự án, sau đó vào thư mục `server`:
    ```bash
    cd server
    ```
3.  Cài đặt các thư viện:
    ```bash
    npm install
    ```

## 2. Cấu hình

1.  Mở file `.env` trong thư mục `server`.
2.  Điền các thông tin sau:
    - `MONGO_URI`: Chuỗi kết nối MongoDB (ví dụ: `mongodb://localhost:27017/janaka_video`)
    - `YOUTUBE_API_KEY`: API Key lấy từ Google Cloud Console (bật YouTube Data API v3).
    - `GEMINI_API_KEY`: API Key lấy từ Google AI Studio.

## 3. Chạy Server

- Chạy chế độ development (tự restart khi sửa code):
  ```bash
  npm run dev
  ```
- Server sẽ chạy tại: `http://localhost:5000`
- Nếu `npm` không được nhận diện, hãy xác nhận Node.js đã được cài và mở lại terminal.

## 4. Kiểm tra

- API YouTube: `http://localhost:5000/api/youtube/trending`
- API Gemini: `POST http://localhost:5000/api/gemini/chat` (Body: `{ "prompt": "Hello" }`). Endpoint này yêu cầu đăng nhập và header `Authorization: Bearer <token>`.
