import type { Metadata } from 'next'
import { Inter, JetBrains_Mono } from 'next/font/google'
import { Analytics } from '@vercel/analytics/next'
import './globals.css'
import { config } from '@/lib/config'

const inter = Inter({
  subsets: ["latin"],
  variable: '--font-inter'
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: '--font-jetbrains-mono'
})

export const metadata: Metadata = {
  title: `$COFFEEBANK - BUILT ON TRUST | Auto $COFFEE Airdrops`,
  description: config.tokenDescription,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: '$COFFEEBANK - BUILT ON TRUST',
    description: 'Jeets fund the vault, hodlers earn the interest. Hold $COFFEEBANK, receive $COFFEE airdrops automatically. 🏦',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: '$COFFEEBANK - BUILT ON TRUST' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: '$COFFEEBANK - BUILT ON TRUST',
    description: 'Jeets fund the vault, hodlers earn the interest. Hold $COFFEEBANK, get $COFFEE. 🏦',
    images: ['/og-image.jpg'],
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans antialiased bg-[#F1F6F0]">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
