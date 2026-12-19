import Link from "next/link";
import { Icon, SlawEmblem } from "./components/Icons";
import styles from "./StatusPage.module.css";

export default function NotFound() {
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <SlawEmblem size={46} />
        </div>
        <span className={styles.badge}>HTTP 404</span>
        <h1 className={styles.title}>Không tìm thấy trang yêu cầu</h1>
        <p className={styles.description}>
          Đường dẫn bạn truy cập không tồn tại hoặc đã được chuyển sang khu vực
          khác trong hệ thống SLAW.
        </p>
        <div className={styles.actions}>
          <Link href="/Home" className={styles.primaryButton}>
            Mở không gian hỏi đáp
          </Link>
          <Link href="/" className={styles.secondaryButton}>
            <Icon name="arrowLeft" size={16} />
            Trang đăng nhập
          </Link>
        </div>
      </section>
    </main>
  );
}
