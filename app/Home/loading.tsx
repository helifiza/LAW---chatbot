export default function HomeLoading() {
  return (
    <div
      style={{
        minHeight: "100svh",
        display: "grid",
        placeItems: "center",
        background: "var(--bg-canvas)",
        color: "var(--text-muted)",
        fontSize: "13.5px",
        fontWeight: 600,
      }}
      role="status"
      aria-live="polite"
    >
      Đang khởi tạo không gian tra cứu pháp luật SLAW…
    </div>
  );
}
