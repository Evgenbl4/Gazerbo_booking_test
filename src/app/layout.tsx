import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata = {
  title: "Бронирование беседки",
  description: "Система бронирования беседки в жилом комплексе Оазис",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"
        />
        <meta name="format-detection" content="telephone=no" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Бронирование беседки" />
        <meta name="theme-color" content="#000000" />

        {/* Telegram WebApp */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                var script = document.createElement('script');
                script.src = 'https://cdn.jsdelivr.net/npm/@twa-dev/sdk@latest/dist/index.js';
                script.onload = function() {
                  window.Telegram = window.Telegram || {};
                  window.Telegram.WebApp = window.Telegram.WebApp || {};
                };
                document.head.appendChild(script);
              })();
            `,
          }}
        />
      </head>
      <body className={inter.className}>{children}</body>
    </html>
  );
}