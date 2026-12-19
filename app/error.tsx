"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Icon, SlawEmblem } from "./components/Icons";
import styles from "./StatusPage.module.css";

export default function GlobalRouteError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[SLAW UI Error]", error);
  }, [error]);

  return (
    <main className={styles.page}>
      <section className={styles.card} role="alert">
        <div style={{ display: "flex", justifyContent: "center" }}>
          <SlawEmblem size={46} />
        </div>
        <span className={styles.badge}>
          <Icon name="alert" size={14} />
          Sự cố hiển thị giao diện
        </span>
        <h1 className={styles.title}>Đã xảy ra lỗi không mong muốn</h1>
        <p className={styles.description}>
          {error.message ||
            "Trang hiện tại gặp sự cố khi tải dữ liệu. Bạn có thể thử tải lại phân vùng này hoặc quay về trang chính."}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => unstable_retry()}
          >
            <Icon name="refresh" size={16} />
            Thử lại
          </button>
          <Link href="/Home" className={styles.secondaryButton}>
            Về không gian làm việc
          </Link>
        </div>
      </section>
    </main>
  );
}
