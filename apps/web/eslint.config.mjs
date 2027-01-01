import path from "node:path";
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
    // Resolved from this app, so runs from the root and from here agree.
    settings: {
      "import-x/resolver": {
        typescript: {
          project: path.join(import.meta.dirname, "tsconfig.json"),
        },
      },
      next: { rootDir: import.meta.dirname },
    },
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
