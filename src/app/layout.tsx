import type { Metadata } from "next";
import "@frontend/styles/globals.css";
import { ThemeProvider } from "@frontend/components/theme-provider";

export const metadata: Metadata = {
  title: "MoneyFeed — Market intelligence for your next decision",
  description: "Understand what is moving markets with evidence-first intelligence for Indian investors.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><ThemeProvider>{children}</ThemeProvider></body></html>;
}
