import type { Metadata, Viewport } from "next";
import "./globals.css";
import { UpdatePopup } from "@/components/UpdatePopup";

export const metadata: Metadata = {
  title: "Billie",
  description: "Point of sale for shops and supermarkets",
  applicationName: "Billie",
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900">
        {children}
        <UpdatePopup />
      </body>
    </html>
  );
}
