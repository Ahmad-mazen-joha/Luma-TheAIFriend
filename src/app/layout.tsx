import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Luma — AI Robot Companion',
  description:
    'Full-screen interactive AI robot companion with spring-interpolated animated expressions, switchable OLED, LED Matrix, and Cyber Glass face styles, webcam eye tracking, and an Arabic TinyVoca TTS voice.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-[#070b14] text-slate-100 antialiased overflow-hidden select-none">
        {children}
      </body>
    </html>
  );
}
