import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, SlawEmblem } from "./Icons";
import styles from "./LegalPolicyLayout.module.css";

export function LegalPolicyLayout({
  eyebrow,
  title,
  updatedAt,
  otherLink,
  children,
}: {
  eyebrow: string;
  title: string;
  updatedAt: string;
  otherLink: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <header className={styles.topBar}>
        <Link href="/" className={styles.brand}>
          <SlawEmblem size={32} />
          <span className={styles.brandName}>SLaw</span>
        </Link>
        <div className={styles.topActions}>
          <Link href="/SignUp" className={styles.navLink}>
            <Icon name="arrowLeft" size={14} />
            Đăng ký
          </Link>
          <Link href="/" className={styles.navLink}>
            Đăng nhập
          </Link>
        </div>
      </header>

      <main className={styles.container}>
        <article className={styles.card}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.meta}>Áp dụng cho hệ thống SLaw · {updatedAt}</p>

          <div className={styles.content}>{children}</div>

          <footer className={styles.switchLinks}>
            <Link href={otherLink.href} className={styles.accentLink}>
              Xem {otherLink.label} →
            </Link>
            <Link href="/Home" className={styles.accentLink}>
              Mở không gian hỏi đáp →
            </Link>
          </footer>
        </article>
      </main>
    </div>
  );
}
