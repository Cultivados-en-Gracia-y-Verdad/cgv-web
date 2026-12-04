import type { Metadata } from "next";
import "./globals.css";
import "./participant.css";
import "./article.css";
import "./demo.css";

export const metadata: Metadata = {
  title: "Formularios CGV",
  description: "Formularios privados para Mensajeros y autores invitados de CGV.",
  referrer: "no-referrer",
  icons: {
    icon: "/favicon.ico",
    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="antialiased">{children}</body>
    </html>
  );
}
