import type { Metadata } from "next";
import { Fraunces, Inter, JetBrains_Mono } from "next/font/google";
import { Sidebar } from "@/components/Sidebar";
import "./globals.css";

const display = Fraunces({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-display",
});

const body = Inter({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-body",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: {
    default: "NammaCareer",
    template: "%s · NammaCareer",
  },
  description: "Personal career command center",
  icons: {
    icon: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full overflow-hidden">
      <body
        className={`${display.variable} ${body.variable} ${mono.variable} h-full overflow-hidden bg-bg font-body text-ink antialiased`}
      >
        <div className="flex h-screen w-screen overflow-hidden">
          <Sidebar />
          <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-bg">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
