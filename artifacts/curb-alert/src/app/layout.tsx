import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import ServiceWorker from "@/components/ServiceWorker";

export const metadata: Metadata = {
  title: "Curb Alert: Tweaker Simulator Online",
  description: "3D open-world multiplayer satire. Dig trash, grab curb alerts, dodge cops, build an empire. Wipes monthly.",
  applicationName: "Curb Alert",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Curb Alert" },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  other: { "mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#09090b",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="overscroll-none bg-zinc-950 text-white antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
