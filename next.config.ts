import type { NextConfig } from "next";
import { engineVersion } from "./src/benchmark/engine-version";
const config: NextConfig = {
  env: { NEXT_PUBLIC_ENGINE_VERSION: engineVersion() },
};
export default config;
