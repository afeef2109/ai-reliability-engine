/** @type {import('next').NextConfig} */
module.exports = {
  poweredByHeader: false,
  // This project only serves the API. People who open it are sent to the website.
  async redirects() {
    return [{ source: "/", destination: "https://stable-ai-api-server.vercel.app/", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }
        ]
      }
    ];
  }
};
