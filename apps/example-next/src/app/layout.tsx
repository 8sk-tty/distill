import "@8sk-tty/distill/styles.css";
import type { ReactNode } from "react";

export const metadata = { title: "Distill example (Next.js)" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
