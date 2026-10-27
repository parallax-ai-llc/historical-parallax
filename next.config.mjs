// @ts-check

// Static export served as Cloudflare Workers static assets (wrangler.jsonc).
// Articles and maps only change on deploy, so every page is prerendered at build
// time; /api/search is answered by worker/index.ts and headers live in public/_headers.
/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  poweredByHeader: false,

  // Render <title>/<meta> blockingly in <head> for ALL user-agents instead
  // of Next.js's default streaming-metadata behavior. The default only puts
  // metadata in <head> for a fixed list of bots; that list misses Lighthouse
  // 12+ (whose UA no longer contains "Chrome-Lighthouse") and the main
  // Googlebot UA, so dynamic routes (articles, maps) shipped <title>/
  // <meta name="description"> inside <body>. The page already awaits its
  // data for content, so making metadata blocking adds no real latency.
  htmlLimitedBots: /.*/,

  // No image optimizer in a static export: images load from Wikimedia as-is.
  images: {
    unoptimized: true,
  },

  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
