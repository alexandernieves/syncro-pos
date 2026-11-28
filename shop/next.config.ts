import type { NextConfig } from "next";
const nextConfig: NextConfig = {
    output: "standalone",
    allowedDevOrigins: [
        "syncro.shop",
        "syncro.shop:3000",
        "syncro.shop:3005",
        "localhost:3000",
        "127.0.0.1:3000"
    ],
    images: {
        remotePatterns: [
            {
                protocol: "https",
                hostname: "images.unsplash.com"
            },
            {
                protocol: "https",
                hostname: "utfs.io"
            },
            {
                protocol: "https",
                hostname: "*.ufs.sh"
            },
            {
                protocol: "https",
                hostname: "i.dummyjson.com"
            },
            {
                protocol: "https",
                hostname: "cdn.dummyjson.com"
            },
            {
                protocol: "https",
                hostname: "a0.muscache.com"
            }
        ]
    },
    // Product URLs from the old booking template
    async redirects() {
        return [{ source: "/listings/:id", destination: "/producto/:id", permanent: true }];
    },
};
export default nextConfig;
