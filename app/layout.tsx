import type { Metadata } from "next";
import { FirebaseProvider } from "@/lib/firebase/provider";
import { I18nProvider } from "@/lib/i18n";
import { LIFETIME_PRICE, WHATSAPP_NUMBER } from "@/lib/server/config";
import { landingFontClass } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "fasttrack — video card editor",
  description:
    "Combine videos with transitions, trim, text, and music, then export MP4 directly in your browser.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={landingFontClass} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              '(function(){try{var t=localStorage.getItem("fasttrack-theme");if(t!=="dark"&&t!=="light"){t="dark"}document.documentElement.dataset.theme=t;var l=localStorage.getItem("fasttrack-lang");document.documentElement.lang=l==="id"?"id":"en"}catch(e){}})();',
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body>
        <I18nProvider>
          <FirebaseProvider
            initialFallbackSettings={{
              lifetimePrice: LIFETIME_PRICE,
              whatsappNumber: WHATSAPP_NUMBER,
            }}
          >
            {children}
          </FirebaseProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
