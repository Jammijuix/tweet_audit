import type { NextConfig } from "next";

// Built as plain files, which the backend serves, so the site and API share one address.
const nextConfig: NextConfig = {
  output: "export",
};

export default nextConfig;
