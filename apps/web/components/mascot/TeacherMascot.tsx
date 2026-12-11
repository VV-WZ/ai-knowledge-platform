import { cn } from "@/lib/cn";

/**
 * 蓝发 AI 老师 —— 平台吉祥物。
 * 纯 SVG 内联，用作 AI 助手入口、空状态与首次引导；默认装饰性，
 * 需要语义时传入 title。不会自动播放动画，避免干扰阅读。
 */
export function TeacherMascot({
  size = 96,
  className,
  title,
  variant = "full",
}: {
  size?: number;
  className?: string;
  title?: string;
  variant?: "full" | "head";
}) {
  const headOnly = variant === "head";
  return (
    <svg
      width={size}
      height={size}
      viewBox={headOnly ? "22 18 76 76" : "0 0 120 120"}
      fill="none"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={cn("shrink-0", className)}
    >
      {title ? <title>{title}</title> : null}
      {!headOnly ? (
        <>
          {/* 肩部与白衬衫 */}
          <path
            d="M24 120c1.8-17.5 14.6-27 36-27s34.2 9.5 36 27H24Z"
            fill="#EEF2FF"
            stroke="#C7D2FE"
            strokeWidth="2"
          />
          <path
            d="M52 92h16v10.5c0 3.7-3.6 6.5-8 6.5s-8-2.8-8-6.5V92Z"
            fill="#FCE7D2"
          />
          {/* 西装外套 */}
          <path
            d="M31 120c1-11.6 6.6-19.3 17-23.4l9.6 12.7-7.4 10.7H31Z"
            fill="#4338CA"
          />
          <path
            d="M89 120c-1-11.6-6.6-19.3-17-23.4l-9.6 12.7 7.4 10.7H89Z"
            fill="#4338CA"
          />
          <path
            d="m60 96 12-7.4v31.4h-8V103l-4 3-4-3v17H48V88.6L60 96Z"
            fill="#FFFFFF"
          />
          {/* 手里的书 */}
          <path d="M42 112h16v10H42z" fill="#0EA5E9" />
          <path d="M58 112h14v10H58z" fill="#38BDF8" />
          <path d="M50 117h2M64 117h3" stroke="#E0F2FE" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : null}

      {/* 后发 */}
      <path
        d="M31 57c0-17 12.6-29 29-29s29 12 29 29v12c0 6-4.4 9-8.5 9H39.5c-4.1 0-8.5-3-8.5-9V57Z"
        fill="#1E3A8A"
      />
      {/* 脸 */}
      <path
        d="M39 55c0-12.7 9.2-22 21-22s21 9.3 21 22v8c0 12.2-9.2 21-21 21s-21-8.8-21-21v-8Z"
        fill="#FCE7D2"
      />
      {/* 耳朵 */}
      <ellipse cx="37.5" cy="61" rx="3.5" ry="5" fill="#F4D3B8" />
      <ellipse cx="82.5" cy="61" rx="3.5" ry="5" fill="#F4D3B8" />
      {/* 刘海与侧发 */}
      <path
        d="M37 54c0-13.8 9.8-24 23-24 13.6 0 23 10.2 23 24 0 2.4-.3 5-1.2 7.4-2.4-8.6-8.7-13.1-17.9-13.6-4.1 3.8-9.6 6-16.4 6.6-3.1 2.2-5.6 6.2-6.9 12.2C37.6 63.2 37 58.8 37 54Z"
        fill="#2563EB"
      />
      <path
        d="M36.5 55c0 7.6 1.6 12.8 4.8 16.2-3.9-.4-6.3-4.2-6.3-10.6 0-3.1.5-5.6 1.5-7.4v1.8Z"
        fill="#1E3A8A"
      />
      <path
        d="M83.5 55c0 7.6-1.6 12.8-4.8 16.2 3.9-.4 6.3-4.2 6.3-10.6 0-3.1-.5-5.6-1.5-7.4v1.8Z"
        fill="#1E3A8A"
      />
      {/* 发梢高光 */}
      <path
        d="M50 37.5c5-3.8 12.4-4.2 18-1"
        stroke="#60A5FA"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.75"
      />

      {/* 眼镜 */}
      <rect x="43.5" y="54.5" width="13" height="11" rx="5.5" stroke="#334155" strokeWidth="1.8" />
      <rect x="63.5" y="54.5" width="13" height="11" rx="5.5" stroke="#334155" strokeWidth="1.8" />
      <path d="M56.5 59.5h7" stroke="#334155" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M43.5 58.5 39 57.5M76.5 58.5 81 57.5" stroke="#334155" strokeWidth="1.6" strokeLinecap="round" />
      {/* 眼睛与微笑 */}
      <circle cx="50" cy="60" r="1.8" fill="#1F2937" />
      <circle cx="70" cy="60" r="1.8" fill="#1F2937" />
      <path d="M55 72c3 2.6 7 2.6 10 0" stroke="#B45309" strokeWidth="2" strokeLinecap="round" />
      {/* 腮红 */}
      <ellipse cx="45" cy="68" rx="3" ry="1.8" fill="#FCA5A5" opacity="0.55" />
      <ellipse cx="75" cy="68" rx="3" ry="1.8" fill="#FCA5A5" opacity="0.55" />

      {/* 知识点缀 */}
      <path
        d="M96 34l1.6 4.4L102 40l-4.4 1.6L96 46l-1.6-4.4L90 40l4.4-1.6L96 34Z"
        fill="#A5B4FC"
      />
      <circle cx="28" cy="40" r="2" fill="#C7D2FE" />
    </svg>
  );
}
