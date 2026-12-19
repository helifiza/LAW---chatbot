import type { Metadata } from "next";
import { LegalPolicyLayout } from "../components/LegalPolicyLayout";

export const metadata: Metadata = {
  title: "Điều khoản sử dụng",
};

export default function TermsPage() {
  return (
    <LegalPolicyLayout
      eyebrow="Quy định pháp lý hệ thống"
      title="Điều khoản sử dụng SLAW"
      updatedAt="Phiên bản 2.0"
      otherLink={{ href: "/privacy", label: "Chính sách bảo mật" }}
    >
      <section>
        <h2>1. Phạm vi và mục đích hệ thống</h2>
        <p>
          SLAW là nền tảng hỗ trợ tra cứu, tóm tắt, đối chiếu và trích xuất đồ
          thị quan hệ pháp lý từ các tệp văn bản PDF tiếng Việt do chính người
          dùng tải lên trong từng phiên làm việc.
        </p>
      </section>

      <section>
        <h2>2. Miễn trừ trách nhiệm tư vấn pháp lý chính thức</h2>
        <p>
          Mặc dù SLAW áp dụng cơ chế kiểm chứng trích dẫn ngữ nghĩa nghiêm ngặt
          đến từng trang và Điều khoản, câu trả lời do mô hình ngôn ngữ tổng hợp
          chỉ mang tính chất hỗ trợ nghiên cứu và tham khảo nội bộ. Nội dung từ
          SLAW <strong>không thay thế</strong> văn bản công báo gốc hoặc ý kiến
          tư vấn pháp lý chính thức của luật sư, cơ quan nhà nước có thẩm quyền.
        </p>
      </section>

      <section>
        <h2>3. Yêu cầu đối với tài liệu tải lên</h2>
        <ul>
          <li>
            Người dùng chịu trách nhiệm về quyền hợp pháp khi tải tệp PDF lên hệ
            thống.
          </li>
          <li>
            Hệ thống hỗ trợ tệp PDF có lớp văn bản (text layer), dung lượng tối
            đa 10 MB mỗi tệp và tối đa 5 tài liệu hoạt động trong một phiên trò
            chuyện. Tài liệu dạng ảnh quét (scan) cần được nhận dạng ký tự quang
            học (OCR) trước khi tải lên.
          </li>
          <li>
            Không tải lên tệp chứa mã độc hoặc lợi dụng nội dung tài liệu để can
            thiệp trái phép vào chỉ dẫn hệ thống (prompt injection).
          </li>
        </ul>
      </section>

      <section>
        <h2>4. Quản lý tài khoản và phiên làm việc</h2>
        <p>
          Mỗi người dùng được cấp không gian phiên làm việc tách biệt. Quản trị
          viên hệ thống có quyền khôi phục các phiên bị xóa mềm trong thùng rác
          theo quy chế vận hành nội bộ của đơn vị triển khai.
        </p>
      </section>
    </LegalPolicyLayout>
  );
}
