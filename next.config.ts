import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Billie is almost entirely per-user, per-shop data, so pages render on request.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
