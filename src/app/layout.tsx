import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { SplashScreen } from "@/components/pwa/SplashScreen";
import { AppProvider } from "@/context/AppContext";
import { getFirebaseConfigFromEnv } from "@/lib/firebase/config";
import { SPLASH_STORAGE_KEY } from "@/lib/splash";
import "./globals.css";

// The server always sends the splash; React can only remove it after hydrating.
const HIDE_SEEN_SPLASH = `try{if(sessionStorage.getItem("${SPLASH_STORAGE_KEY}")==="1")document.documentElement.dataset.splashSeen=""}catch{}`;

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lista Smart",
  description:
    "Lista de compras inteligente com entrada por voz, persistência offline e histórico de preços.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Lista Smart",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#fecc4c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const firebaseConfig = getFirebaseConfigFromEnv();

  return (
    <html
      lang="pt-BR"
      className={poppins.variable}
      // The script below may add data-splash-seen before React hydrates.
      suppressHydrationWarning
    >
      <body className="antialiased">
        <script dangerouslySetInnerHTML={{ __html: HIDE_SEEN_SPLASH }} />
        <SplashScreen />
        <ServiceWorkerRegister />
        <AppProvider firebaseConfig={firebaseConfig}>{children}</AppProvider>
      </body>
    </html>
  );
}
