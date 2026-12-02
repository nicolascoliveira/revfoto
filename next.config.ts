import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "gestate-resale-thinness.ngrok-free.dev",
    "*.ngrok-free.dev",
  ],
  serverExternalPackages: ["bullmq", "ioredis", "sharp"],
  images: {
    unoptimized: false,
  },
  experimental: {
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
    optimizePackageImports: ["lucide-react", "date-fns", "react-day-picker"],
  },
};

export default nextConfig;

