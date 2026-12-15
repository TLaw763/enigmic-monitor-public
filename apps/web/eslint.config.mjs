import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

// The old .eslintrc.json ("next/core-web-vitals") as the flat config
// eslint-config-next 16 ships (next lint is gone in Next 16).
export default defineConfig([
  ...nextVitals,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
  {
    // New in eslint-plugin-react-hooks 7 (React Compiler rules); next lint
    // never ran them. Warnings for now: 6 spots in audit-section
    // and workspace-settings need a reviewed fix (syncing props
    // into state, a mounted flag, Date.now() during render).
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
]);
