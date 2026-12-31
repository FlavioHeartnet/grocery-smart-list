import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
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
    icon: "/icons/icon.svg",
    apple: "/icons/icon.svg",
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
        <ServiceWorkerRegister />
        <AppProvider firebaseConfig={firebaseConfig}>{children}</AppProvider>
      </body>
    </html>
  );
}
