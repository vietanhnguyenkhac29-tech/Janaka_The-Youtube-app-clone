# Janaka Video — Nền tảng học lập trình qua video không quảng cáo

Janaka Video là ứng dụng web tiếng Việt giúp người học khám phá, xem và ghi chú bài học lập trình một cách tập trung, mượt mà trên cả máy tính và điện thoại. Dự án kết hợp **frontend offline-first** (HTML/CSS/JS thuần, PWA) và **backend API** (Node.js/Express/MongoDB tích hợp YouTube Data API & Gemini AI Proxy).

> **Lưu ý:** Janaka Video là dự án độc lập, không liên kết hoặc được YouTube, Google hay Gemini bảo trợ. Trình phát sử dụng `youtube-nocookie.com` để hạn chế theo dõi; trải nghiệm quảng cáo phụ thuộc vào YouTube và từng video.

[![Live Demo - GitHub Pages](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-c4473a?logo=githubpages&logoColor=white)](https://vietanhnguyenkhac29-tech.github.io/Janaka_The-Youtube-app-clone/)
[![GitHub Repository](https://img.shields.io/badge/GitHub-Repository-181717?logo=github)](https://github.com/vietanhnguyenkhac29-tech/Janaka_The-Youtube-app-clone)

## Truy cập trực tiếp

- **Website (GitHub Pages):** https://vietanhnguyenkhac29-tech.github.io/Janaka_The-Youtube-app-clone/
- **Kho Tài nguyên Dev (VietHub Resources):** https://vietanhnguyenkhac29-tech.github.io/Janaka_The-Youtube-app-clone/resources.html
- **Mã nguồn GitHub:** https://github.com/vietanhnguyenkhac29-tech/Janaka_The-Youtube-app-clone

## Tính năng nổi bật

- **Trang chủ siêu nhanh (YouTube Facade):** 25 khóa học lập trình được chọn lọc dưới dạng thumbnail tải chậm (`loading="lazy"`), chỉ nạp trình phát `youtube-nocookie.com` khi người dùng bấm xem.
- **Tự động dừng âm thanh nền:** Rời trang xem video, nhấn nút **Quay lại**, bấm logo hoặc dùng nút **Back/Forward** của trình duyệt đều tự động dừng & giải phóng trình phát video/âm thanh.
- **Trải nghiệm học tập (Study Mode):** Đánh dấu **Đã hoàn thành** (cập nhật thanh tiến độ trang chủ), **Ghi chú bài học** cá nhân theo từng video, Lịch sử / Video đã thích / Xem sau, Xuất & Nhập dữ liệu JSON.
- **Responsive chuẩn ứng dụng:** Thanh tìm kiếm mở rộng & thanh điều hướng đáy (Bottom Navigation) trên mobile, bàn phím tắt (`/` tìm kiếm, `Esc` đóng modal/drawer).
- **Warm Dark Mode & Cài đặt:** Đồng bộ chế độ sáng/tối ấm trên cả trang chính lẫn trang Tài nguyên Dev.
- **Thư viện sách 3D & Coding Games:** 12 sách tóm tắt ngôn ngữ (gồm cả Java) và 17 trò chơi lập trình (`Code Quiz`, `Debug Master`, `Regex Riddle`, `Speed Typing`, ...).
- **Offline-first & PWA:** Chạy mượt mà trên GitHub Pages không báo lỗi mạng; hỗ trợ lưu video cục bộ bằng IndexedDB và Service Worker *network-first*.
- **Backend API bảo mật (tùy chọn):** Tích hợp JWT Auth, Gemini AI Proxy (header `x-goog-api-key`), YouTube Data API (có TTL cache), upload/stream video có kiểm tra quyền sở hữu và rate limiting.

## Cấu trúc thư mục

```text
.
├── index.html                 # Trang web chính (SPA)
├── resources.html             # Kho tài liệu lập trình VietHub Resources
├── css/
│   └── style.css              # Giao diện, Responsive & Warm Dark Mode
├── js/
│   ├── app.js                 # Logic ứng dụng, Study Mode, Games & Offline Storage
│   └── youtube-api.js         # Client gọi YouTube API (động theo cấu hình backend)
├── mobile/
│   ├── manifest.json          # Metadata cài đặt PWA
│   ├── pwa.js                 # Đăng ký Service Worker
│   └── sw.js                  # Service Worker (network-first, hỗ trợ offline)
├── docs/
│   ├── CHANGELOG.md           # Nhật ký thay đổi
│   └── IMPROVEMENTS.md        # Tài liệu ghi chú cải tiến
├── server/                    # Backend API độc lập (Node.js + Express + MongoDB)
│   ├── config/                # Kết nối MongoDB
│   ├── controllers/           # Auth, YouTube, Gemini, Video controllers
│   ├── middleware/            # JWT auth middleware
│   ├── models/                # Mongoose schemas (User, Video)
│   ├── routes/                # Express routes
│   ├── server.js              # Điểm khởi chạy server (security headers + rate limit)
│   ├── package.json
│   └── README.md
├── .github/workflows/
│   └── pages.yml              # Build dist/ sạch & deploy GitHub Pages
├── .gitignore
└── README.md
```

## Chạy dự án local

### 1. Clone repository

```bash
git clone https://github.com/vietanhnguyenkhac29-tech/Janaka_The-Youtube-app-clone.git
cd Janaka_The-Youtube-app-clone
```

### 2. Chạy Frontend

Phục vụ qua HTTP local (không mở trực tiếp bằng `file://`):

```bash
python -m http.server 4173 --bind 127.0.0.1
```

Mở trình duyệt tại `http://127.0.0.1:4173/`.

### 3. Chạy Backend (Tùy chọn — bật Đăng nhập Cloud, YouTube API & Gemini AI)

```bash
cd server
npm install
npm run dev
```

Tạo `server/.env` (không commit file này):

```dotenv
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/janaka_video
JWT_SECRET=replace-with-a-long-random-secret
YOUTUBE_API_KEY=your-youtube-data-api-key
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.5-flash
ALLOWED_ORIGINS=http://localhost:5500,http://127.0.0.1:5500,http://localhost:4173,http://127.0.0.1:4173
MAX_UPLOAD_MB=200
```

Sau khi server chạy tại `http://localhost:5000`, mở mục **Cài đặt** trên giao diện web và lưu địa chỉ Backend API là `http://localhost:5000`.

## API Backend

| Phương thức | Endpoint | Quyền truy cập | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Kiểm tra trạng thái server |
| `GET` | `/api/youtube/trending` | Public | Video thịnh hành (cache 5 phút) |
| `GET` | `/api/youtube/search?q=<kw>` | Public | Tìm video YouTube |
| `GET` | `/api/youtube/category?categoryId=<id>` | Public | Video theo danh mục |
| `GET` | `/api/youtube/details?id=<id>` | Public | Chi tiết video |
| `POST` | `/api/auth/register` | Public | Đăng ký tài khoản |
| `POST` | `/api/auth/login` | Public | Đăng nhập & nhận JWT |
| `GET` | `/api/auth/me` | JWT | Thông tin tài khoản hiện tại |
| `POST` | `/api/gemini/chat` | JWT | Chat Gemini AI qua proxy bảo mật |
| `GET` | `/api/videos` | Public | Danh sách video upload |
| `GET` | `/api/videos/stream/:filename` | Public | Stream video hỗ trợ HTTP Range |
| `POST` | `/api/videos/upload` | JWT | Upload video (MP4/WebM/Ogg, kiểm tra MIME + ext + dung lượng) |
| `DELETE` | `/api/videos/:id` | JWT (Owner/Admin) | Xóa video đã upload |

## Triển khai GitHub Pages

Workflow [pages.yml](.github/workflows/pages.yml) tự động đóng gói chỉ các file frontend (`index.html`, `resources.html`, `css/`, `js/`, `mobile/`) vào `dist/` (tuyệt đối không xuất bản `server/` hay file nội bộ) mỗi khi push lên nhánh `main`.

Website live: **https://vietanhnguyenkhac29-tech.github.io/Janaka_The-Youtube-app-clone/**

## Bảo mật

- Không commit `server/.env`, JWT secret hay API key.
- Mọi dữ liệu người dùng hiển thị động đều được escape HTML và kiểm tra allowlist URL `youtube-nocookie.com`.
- Upload video yêu cầu JWT, xác thực kép MIME type & phần mở rộng file, giới hạn dung lượng và đổi tên bằng `crypto.randomUUID()`.

---

**Janaka Video** · Phát triển bởi [vietanhnguyenkhac29-tech](https://github.com/vietanhnguyenkhac29-tech).
