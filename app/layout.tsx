import Script from "next/script";
import type { Metadata } from "next";
import { Instrument_Serif, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { I18nProvider } from "@/components/i18n-provider";
import { WebVitals } from "@/components/web-vitals";
import { AsciiField } from "@/components/ascii/ascii-field";
import { AndroidAppBanner } from "@/components/android-app-banner";
import "./globals.css";

const instrumentSerif = Instrument_Serif({
  variable: "--font-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  fallback: ["Noto Serif KR", "Times New Roman", "serif"],
});

const geistMono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  fallback: ["ui-monospace", "Consolas", "monospace"],
});

export const metadata: Metadata = {
  title: {
    default: "Historical Parallax",
    template: "%s | Historical Parallax",
  },
  description: "Explore historical figures and events from multiple perspectives",
  keywords: ["history", "figures", "politics", "biography", "encyclopedia", "historical figures"],
  authors: [{ name: "Parallax AI" }],
  creator: "Parallax AI",
  metadataBase: new URL("https://historical.parallax.kr"),
  openGraph: {
    title: "Historical Parallax",
    description: "Explore historical figures and events from multiple perspectives",
    url: "https://historical.parallax.kr",
    siteName: "Historical Parallax",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Historical Parallax",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Historical Parallax",
    description: "Explore historical figures and events from multiple perspectives",
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/brand-mark.svg", type: "image/svg+xml" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon-64x64.png", sizes: "64x64", type: "image/png" },
      { url: "/favicon-128x128.png", sizes: "128x128", type: "image/png" },
      { url: "/favicon-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/site.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <Script src="https://www.googletagmanager.com/gtag/js?id=G-5SN32GV096" strategy="afterInteractive" />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-5SN32GV096', { service: 'historical' });
          `}
        </Script>
      </head>
      <body className={`${instrumentSerif.variable} ${geistMono.variable} font-sans antialiased`}>
        <WebVitals />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <I18nProvider>
            <a href="#main-content" className="skip-link">
              Skip to main content
            </a>
            <AsciiField />
            <div id="main-content" role="main" tabIndex={-1}>
              {children}
            </div>
            <AndroidAppBanner />
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
