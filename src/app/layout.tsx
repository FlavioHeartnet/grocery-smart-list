import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { SplashScreen } from "@/components/pwa/SplashScreen";
import { AppProvider } from "@/context/AppContext";
import { getFirebaseConfigFromEnv } from "@/lib/firebase/config";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Grocery Smart List",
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
  themeColor: "#059669",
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
    <html lang="pt-BR">
      <body className="antialiased bg-slate-50 text-slate-900">
        <SplashScreen />
        <ServiceWorkerRegister />
        <AppProvider firebaseConfig={firebaseConfig}>{children}</AppProvider>
      </body>
    </html>
  );
}
