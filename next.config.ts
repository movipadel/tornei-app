import type { NextConfig } from "next";
import nextPwa from "@ducanh2912/next-pwa";

const withPWA = nextPwa({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  customWorkerSrc: "worker",

  workboxOptions: {
    runtimeCaching: [
      {
        urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
        handler: "NetworkOnly",
        method: "GET",
      },
    ],
  },
});

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/admin/lessons/*/poster": ["./src/lib/lessonPosterV13/fonts/*.ttf", "./src/lib/lessonPosterV13/ASSET_PRONTI/*.png"],
    "/api/admin/lessons/teachers/*/demo-poster": ["./src/lib/lessonPosterV13/fonts/*.ttf", "./src/lib/lessonPosterV13/ASSET_PRONTI/*.png"],
    "/api/admin/lessons/teachers/*/photo": ["./src/lib/lessonPosterV13/ASSET_PRONTI/*.png"],
  },
  serverExternalPackages: [
    "@resvg/resvg-js",
    "@resvg/resvg-js-win32-x64-msvc",
  ],

  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "tornei-app.vercel.app" }],
        destination: "https://tornei.movipadel.it/:path*",
        permanent: true,
      },
    ];
  },
};

export default withPWA(nextConfig);
