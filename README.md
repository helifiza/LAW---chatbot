# SLAW

SLAW là chatbot hỏi đáp tài liệu pháp luật tiếng Việt. Sau khi người dùng tải PDF có lớp văn bản, ứng dụng chia nội dung theo chương, mục và điều, lập chỉ mục rồi tìm các đoạn liên quan để trả lời kèm trích dẫn. PDF dạng ảnh cần được OCR trước khi tải lên.

## Chạy bằng Docker Compose

Cài Docker Desktop với Linux containers hoặc Docker Engine kèm Docker Compose v2.24 trở lên. Mở PowerShell tại thư mục gốc dự án và chạy lần đầu bằng lệnh sau.

```powershell
.\scripts\setup.ps1
```

Script tạo hai tệp cấu hình nếu chúng chưa tồn tại, sinh ngẫu nhiên mật khẩu PostgreSQL cùng khóa JWT, rồi build và khởi động ứng dụng. Máy chủ chỉ cần Docker. Lần build đầu cần Internet và có thể mất vài phút để tải PyTorch bản CPU.

- Trong `.env` ở thư mục gốc, giữ kín `POSTGRES_PASSWORD` và `JWT_SECRET`. Đổi `APP_PORT` nếu cổng 3000 đã được sử dụng.
- Trong `backend/.env`, điền `GEMINI_API_KEY` để lập chỉ mục, tóm tắt và hỏi đáp. Khi chưa có khóa, vẫn có thể đăng ký, đăng nhập và quản lý lịch sử.
- Nếu thiết lập thủ công, sao chép `.env.example` thành `.env` và `backend/.env.example` thành `backend/.env`. Đặt hai chuỗi bí mật dài, ngẫu nhiên và khác nhau cho mật khẩu PostgreSQL và khóa JWT.

Khi đã có cấu hình, khởi động hoặc cập nhật toàn bộ hệ thống bằng một lệnh.

```sh
docker compose up -d --build --wait
```

Mở [SLAW](http://localhost:3000) hoặc [kiểm tra API](http://localhost:3000/api/v1/health). Khi thay khóa Gemini, chạy `docker compose up -d` và kiểm tra `gemini_configured`. Giá trị này chỉ xác nhận ứng dụng đã nhận khóa.

## Kiến trúc

```text
Trình duyệt → 127.0.0.1:3000 → frontend (Next.js)
                                 └─ /api/v1/* → backend:8000 (FastAPI)
                                                   ├─ db:5432 (PostgreSQL 16 + pgvector)
                                                   └─ Gemini API qua HTTPS
```

| Dịch vụ | Vai trò |
| --- | --- |
| frontend | Next.js standalone phục vụ giao diện và chuyển tiếp API cùng nguồn. |
| backend | FastAPI quản lý người dùng, tài liệu, lịch sử, đồ thị pháp lý và RAG. CrossEncoder chạy trong container, tải mô hình lần đầu khi cần. |
| db | PostgreSQL lưu dữ liệu quan hệ, nội dung đoạn trích, metadata JSONB và embedding. FastAPI khởi tạo extension `vector` và các bảng khi khởi động. |

Chỉ cổng giao diện được công bố trên máy. Docker đợi PostgreSQL sẵn sàng trước khi chạy FastAPI rồi mới chạy Next.js. Cấu hình kết nối nội bộ do Compose cung cấp. Bỏ các biến SQLite và Chroma cũ trong cấu hình chạy thường ngày. Nếu từng đặt `DATABASE_URL` riêng, hãy gỡ biến đó để dùng dịch vụ `db`.

Tìm kiếm dùng khoảng cách cosine của pgvector trong phạm vi cuộc trò chuyện và bộ lọc tài liệu, sau đó kết hợp BM25, RRF và CrossEncoder. Kích thước mặc định là 768. Nếu đổi mô hình hoặc số chiều embedding, cần lập chỉ mục lại trong CSDL mới. Ứng dụng kiểm tra cấu hình để tránh trộn vector không tương thích.

## Vận hành và sao lưu

```sh
docker compose ps
docker compose logs -f backend
docker compose run --rm backup
docker compose down
```

Volume `postgres_data` giữ dữ liệu sau khi dừng hoặc build lại. Volume `model_cache` giữ bộ nhớ đệm mô hình. **Lệnh `docker compose down -v` xóa cả hai volume.** Giữ tệp `.env` cùng mật khẩu gốc vì đổi biến môi trường không tự đổi mật khẩu trong volume đã tạo.

Lệnh backup dùng `pg_dump` và kiểm tra danh mục bằng `pg_restore -l`, lưu tệp `.dump` trong `backend/backup/local/`. Để khôi phục vào **CSDL trống** trên một bản cài mới, đặt tệp trong thư mục này và chạy các lệnh sau trước khi khởi động backend. Thay `state_YYYYMMDDTHHMMSSZ.dump` bằng tên tệp thực.

```sh
docker compose up -d --wait db
docker compose run --rm backup pg_restore --exit-on-error --single-transaction --no-owner -d slaw /backup/state_YYYYMMDDTHHMMSSZ.dump
docker compose up -d --build --wait
```

## Nhập dữ liệu cũ một lần

Chỉ áp dụng khi có dữ liệu SQLite từ phiên bản trước và PostgreSQL đích chưa có tài khoản. Dừng các tiến trình cũ, giữ nguyên `backend/data/slaw_gemini.db` và `backend/data/chroma_gemini/`. Build backend với cùng cấu hình embedding, sau đó chọn **một** lệnh nhập phù hợp.

```sh
docker compose build backend
```

Nếu chưa có tài liệu đã lập chỉ mục, chạy `docker compose run --rm migrate`. Nếu có vector cũ, chạy lệnh dưới đây để cài trình đọc Chroma trong container tạm.

```sh
docker compose run --rm migrate sh -ec "pip install --user --no-cache-dir chromadb==1.5.9 && python import_legacy.py"
```

Công cụ chỉ đọc thư mục gốc và dùng bản sao tạm khi mở Chroma. Các bảng được nhập trong một giao dịch. Nếu số đoạn không khớp với tài liệu, công cụ hủy giao dịch. Sau khi nhập xong, chạy `docker compose up -d --build --wait`.

## Kiểm thử

```sh
docker compose run --rm --build test
docker compose --profile test stop db-test
```

Các bài kiểm thử dùng PostgreSQL và pgvector riêng trên `tmpfs`, mỗi bài có schema riêng. Kiểm thử RAG dùng embedding và câu trả lời giả lập nên không cần khóa Gemini.
