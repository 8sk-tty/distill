import type { NextConfig } from "next";

const config: NextConfig = {
  // The example consumes the built packages (dist), as a real app would.
  reactStrictMode: true,
  // `next dev` would otherwise write a managed block into apps/example-next/AGENTS.md (an untracked file
  // that agents would load as nested project instructions). Both switches are documented for Next 16.5:
  // `agentRules` (docs-pointer block) and `experimental.agentUpgrade` (upgrade-reminder block).
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
