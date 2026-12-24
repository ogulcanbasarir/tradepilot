import type { NextConfig } from "next";

const config: NextConfig = {
  // Projenin kök klasörü burası. Üst klasörlerdeki başka projelerle karışmasın diye yazılır.
  turbopack: { root: __dirname },
};

export default config;
