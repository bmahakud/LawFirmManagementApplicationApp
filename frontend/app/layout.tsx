import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import "./directory-tables.css";
import "./user-forms.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-google",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const baseUrl = process.env.NEXT_PUBLIC_LAWFIRM_APP_URL || 'https://antlegal.anthemgt.com';

export const viewport: Viewport = {
  themeColor: "#0e2340",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: "AntLegal | Modern Law Firm Management Suite & AI Operating System",
    template: "%s | AntLegal",
  },
  description: "AntLegal is the complete operating system for modern law firms. Streamline client intake, AI-powered OCR document drafting, automated court hearing calendars, and seamless legal billing.",
  applicationName: "AntLegal",
  authors: [{ name: "AntLegal Inc.", url: baseUrl }],
  creator: "AntLegal Inc.",
  publisher: "AntLegal Inc.",
  keywords: [
    "law firm management software",
    "legal practice management",
    "AI legal document automation",
    "case management software",
    "court hearing tracking",
    "legal OCR data extraction",
    "law firm billing and payments",
    "advocate case management",
    "paralegal workload management",
    "modern legal technology",
    "AntLegal",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: baseUrl,
    siteName: "AntLegal",
    title: "AntLegal | Modern Law Firm Management Suite",
    description: "The complete AI-powered operating system for modern law firms. Manage cases, automate OCR drafting, track hearings, and streamline legal billing.",
  },
  twitter: {
    card: "summary_large_image",
    title: "AntLegal | Modern Law Firm Management Suite",
    description: "The complete AI-powered operating system for modern law firms. Case management, OCR drafting, hearing calendars, and secure billing.",
    creator: "@AntLegal",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  category: "Legal Technology",
};

import { Toaster } from 'react-hot-toast';
import GlobalErrorHandler from '@/components/platform/GlobalErrorHandler';
import Script from 'next/script';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${plusJakartaSans.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <Script
          id="lawfirm-compat-polyfills"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
(function(g){
  if (!g) return;
  var HEX_TABLE = [];
  for (var i = 0; i < 256; i++) {
    HEX_TABLE[i] = (i < 16 ? "0" : "") + i.toString(16);
  }
  if (typeof g.Uint8Array !== "undefined") {
    if (!g.Uint8Array.prototype.toHex) {
      Object.defineProperty(g.Uint8Array.prototype, "toHex", {
        value: function toHex() {
          var hex = "";
          for (var i = 0; i < this.length; i++) {
            hex += HEX_TABLE[this[i]];
          }
          return hex;
        },
        writable: true, configurable: true, enumerable: false
      });
    }
    if (!g.Uint8Array.fromHex) {
      Object.defineProperty(g.Uint8Array, "fromHex", {
        value: function fromHex(hexStr) {
          if (typeof hexStr !== "string") throw new TypeError("Expected string");
          if (hexStr.length % 2 !== 0) throw new SyntaxError("Invalid hex string length");
          var out = new g.Uint8Array(hexStr.length / 2);
          for (var i = 0; i < hexStr.length; i += 2) {
            out[i / 2] = parseInt(hexStr.substring(i, i + 2), 16);
          }
          return out;
        },
        writable: true, configurable: true, enumerable: false
      });
    }
    if (!g.Uint8Array.prototype.toBase64) {
      Object.defineProperty(g.Uint8Array.prototype, "toBase64", {
        value: function toBase64() {
          var binary = "";
          for (var i = 0; i < this.length; i++) {
            binary += String.fromCharCode(this[i]);
          }
          return typeof g.btoa === "function" ? g.btoa(binary) : "";
        },
        writable: true, configurable: true, enumerable: false
      });
    }
  }
  if (typeof g.Map !== "undefined") {
    if (!g.Map.prototype.getOrInsert) {
      Object.defineProperty(g.Map.prototype, "getOrInsert", {
        value: function(k, v) { if (this.has(k)) return this.get(k); this.set(k, v); return v; },
        writable: true, configurable: true, enumerable: false
      });
    }
    if (!g.Map.prototype.getOrInsertComputed) {
      Object.defineProperty(g.Map.prototype, "getOrInsertComputed", {
        value: function(k, fn) { if (this.has(k)) return this.get(k); var v = fn(k); this.set(k, v); return v; },
        writable: true, configurable: true, enumerable: false
      });
    }
  }
  if (typeof g.Promise !== "undefined" && !g.Promise.withResolvers) {
    Object.defineProperty(g.Promise, "withResolvers", {
      value: function() {
        var res, rej;
        var p = new g.Promise(function(a, b) { res = a; rej = b; });
        return { promise: p, resolve: res, reject: rej };
      },
      writable: true, configurable: true, enumerable: false
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
            `
          }}
        />
        {children}
        <GlobalErrorHandler />
        <Toaster
          position="top-center"
          toastOptions={{
            style: {
              background: '#071526',
              color: '#fff',
              borderRadius: '16px',
              fontWeight: '600',
              fontSize: 'calc(14px + var(--ui-font-increase))',
              padding: '16px 20px',
              boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)'
            },
            success: {
              iconTheme: {
                primary: '#10b981',
                secondary: '#fff',
              },
            },
            error: {
              iconTheme: {
                primary: '#ef4444',
                secondary: '#fff',
              },
            },
          }}
        />
      </body>
    </html>
  );
}
