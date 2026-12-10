import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // CV uploads go through a Server Action; Vercel caps request bodies at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  serverExternalPackages: ["mongodb", "nodemailer", "unpdf"],
};

export default nextConfig;
