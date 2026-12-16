import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TerraScan AI | LiDAR Scanning & 3D Spatial Intelligence Platform',
  description:
    'Production AI-powered LiDAR scanning, 3D point cloud visualization, object detection, terrain analysis, and surface reconstruction platform.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="bg-slate-50 text-slate-900 antialiased dark:bg-obsidian-950 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
