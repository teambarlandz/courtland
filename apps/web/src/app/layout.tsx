import { Logo } from "@courtland/ui";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Courtland",
  description: "Property management platform",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header>
          <Logo />
        </header>
        {children}
      </body>
    </html>
  );
}
