import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/**/*": ["./certs/russian_trusted_ca_bundle.crt"],
  },

  turbopack: {
    rules: {
      ".css": {
        loaders: ["@tailwindcss/turbopack"],
        as: ".css",
      },
    },
  },
};

export default nextConfig;
