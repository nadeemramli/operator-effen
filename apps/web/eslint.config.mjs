import { globalIgnores } from "eslint/config";
import core from "ultracite/eslint/core";
import next from "ultracite/eslint/next";
import react from "ultracite/eslint/react";

const config = [
  ...core,
  ...react,
  ...next,
  globalIgnores(["public/vendor/**"]),
  {
    // next/link and next/image live in this app, not at the workspace root.
    settings: { next: { rootDir: import.meta.dirname } },
  },
  {
    // Rules eslint-config-next enforced here that the presets leave off.
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    rules: {
      "import-x/no-anonymous-default-export": "error",
      "jsx-a11y/alt-text": ["error", { elements: ["img"], img: ["Image"] }],
    },
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    rules: {
      "@typescript-eslint/no-require-imports": "error",
    },
  },
];

export default config;
