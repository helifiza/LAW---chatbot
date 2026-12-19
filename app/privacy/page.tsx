import type { Metadata } from "next";
import { LegalPolicyLayout } from "../components/LegalPolicyLayout";

export const metadata: Metadata = {
  title: "Chính sách bảo mật",
};

export default function PrivacyPage() {
  return (
    <LegalPolicyLayout
      eyebrow="An toàn thông tin & Dữ liệu"
      title="Chính sách bảo mật SLAW"
      updatedAt="Phiên bản 2.0"
      otherLink={{ href: "/terms", label: "Điều khoản sử dụng" }}
    >
      <section>
        <h2>1. Dữ liệu hệ thống thu thập và lưu trữ</h2>
        <ul>
          <li>
            <strong>Thông tin tài khoản:</strong> Họ tên, địa chỉ email, vai trò
            và mật khẩu đã được băm bảo mật trong cơ sở dữ liệu PostgreSQL nội
            bộ.
          </li>
          <li>
            <strong>Dữ liệu phiên tra cứu:</strong> Tệp tạm thời phục vụ trích
            xuất văn bản sẽ tự động được xóa ngay sau khi lập chỉ mục xong; hệ
            thống lưu các đoạn văn bản trích xuất, vector nhúng (pgvector), đồ
            thị điều khoản và lịch sử hội thoại gắn với tài khoản sở hữu.
          </li>
        </ul>
      </section>

      <section>
        <h2>2. Cách ly dữ liệu theo người dùng và phiên</h2>
        <p>
          Mọi truy vấn tìm kiếm vector, BM25 và đồ thị pháp lý đều bị giới hạn
          cứng trong phạm vi phiên trò chuyện thuộc quyền sở hữu của người dùng
          đã xác thực. Người dùng khác không thể truy xuất tài liệu hay lịch sử
          hỏi đáp của bạn.
        </p>
      </section>

      <section>
        <h2>3. Xác thực và Cookie</h2>
        <p>
          SLAW sử dụng <code>HttpOnly Cookie</code> (<code>access_token</code>,
          thời hạn 24 giờ, <code>SameSite=Lax</code>) để bảo vệ phiên đăng nhập
          khỏi truy cập trái phép từ mã kịch bản phía trình duyệt, kết hợp bộ
          nhớ cục bộ chỉ để lưu trạng thái giao diện (chế độ sáng/tối và phiên
          đang mở).
        </p>
      </section>

      <section>
        <h2>4. Xử lý qua dịch vụ mô hình AI</h2>
        <p>
          Khi đơn vị cấu hình khóa <code>GEMINI_API_KEY</code>, các đoạn trích
          liên quan và câu hỏi được gửi qua kết nối HTTPS mã hóa tới Google
          Gemini API để tạo vector nhúng và tổng hợp câu trả lời có trích dẫn.
          Vui lòng tuân thủ quy định phân loại mật của cơ quan trước khi tải lên
          tài liệu hạn chế phổ biến.
        </p>
      </section>
    </LegalPolicyLayout>
  );
}
