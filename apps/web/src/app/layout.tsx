import type { Metadata, Viewport } from "next";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppProvider } from "@/lib/app-context";
import { Shell } from "@/components/shell";
import { RegisterSW } from "@/components/pwa";

export const metadata: Metadata = {
  title: "Black Panther",
  description: "Projects and petty cash, by STACK",
  icons: { icon: "/icon.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Black Panther", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#0b0b0c", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* Before first paint: the saved theme, else dark (Black Panther is a black theme by default). */}
        <script dangerouslySetInnerHTML={{ __html: `try{var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: light)"),t=localStorage.getItem("xc.theme");d.dataset.theme=t==="light"||t==="dark"?t:"dark"}catch(e){}` }} />
      </head>
      <body>
        <RegisterSW />
        <AppProvider>
          <Shell>{children}</Shell>
        </AppProvider>
      </body>
    </html>
  );
}
