/** @type {import('next').NextConfig} */
module.exports = {
  // This project only serves the API. People who open it are sent to the website.
  async redirects() {
    return [{ source: "/", destination: "https://stable-ai-api-server.vercel.app/", permanent: false }];
  }
};
