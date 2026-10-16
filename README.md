# SLAW

## 1. Giới thiệu:

SLAW là chatbot hỗ trợ tra cứu và hỏi đáp về tài liệu pháp luật do người dùng tải lên. Dự án sử dụng RAG để tìm nội dung liên quan trong tài liệu rồi đưa cho mô hình AI tạo câu trả lời kèm nguồn trích dẫn. Ngoài hỏi đáp, chatbot còn hỗ trợ tóm tắt, so sánh văn bản, tra cứu quan hệ và hiệu lực dựa trên thông tin đã trích xuất.
## 2. Kiến trúc hệ thống:

**FRONT-END:** Cho phép người dùng tải tài liệu, đặt câu hỏi, xem lịch sử trò chuyện và kiểm tra nguồn trích dẫn trong câu trả lời.

**BACK-END(FastAPI):** Nhận yêu cầu từ giao diện, quản lý người dùng và các phiên trò chuyện, xử lý tài liệu và gọi Gemini để trả lời câu hỏi.

- **RAG pipeline:** Với câu hỏi tra cứu thông tin cụ thể, luồng xử lý chính gồm:
  1. **Xử lý tài liệu:** Đọc nội dung, chia thành các đoạn nhỏ (chunk) theo Chương/Mục/Điều, chuyển thành vector bằng mô hình embedding và lưu vào Chroma.
  2. **Tạo câu trả lời:** Đưa câu hỏi và các đoạn tìm được cho Gemini, sau đó kiểm tra trích dẫn theo tên file, trang hoặc điều. Nếu không đủ căn cứ, hệ thống thông báo chưa tìm thấy thông tin phù hợp trong tài liệu.
- **Database:** SQLite lưu tài khoản, lịch sử trò chuyện, thông tin tài liệu, điều khoản và quan hệ giữa các văn bản. Chroma lưu vector cùng thông tin nguồn của từng đoạn để phục vụ tìm kiếm và trích dẫn.

## 3. Tech stack:

- **Front-end:** Next.js (React), TypeScript, Tailwind CSS.
- **Back-end:** Python, FastAPI.
- **LLM và embedding:** Gemini để xử lý ngôn ngữ và tạo câu trả lời và embedding
- **Lưu trữ:** SQLite, Chroma.
- **Xử lý tài liệu:** pypdf / unstructured; PDF scan cần OCR trước khi tải lên.
