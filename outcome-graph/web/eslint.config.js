import js from "@eslint/js";
import noUnsanitized from "eslint-plugin-no-unsanitized";
import globals from "globals";

// HTML given to innerHTML, insertAdjacentHTML and the like may only interpolate values wrapped in esc(),
// or in fmt(), which only returns a formatted number, or in docketCredit(), a fixed line with nothing
// from the API in it. The rule goes by the function's name, so every one of them in src/ has to do that.
const escaped = { escape: { methods: ["esc", "fmt", "docketCredit"] } };

// Problems that were here before ESLint are listed in eslint-suppressions.json, as a count per file
// and rule. Anything above the count fails. After fixing some, run `npm run lint:prune` to lower it.
export default [
  { ignores: ["dist/"] },
  js.configs.recommended,
  {
    files: ["**/*.js"],
    plugins: { "no-unsanitized": noUnsanitized },
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser },
    },
    rules: {
      "no-unsanitized/property": ["error", escaped],
      "no-unsanitized/method": ["error", escaped],
    },
  },
  { files: ["*.config.js"], languageOptions: { globals: { ...globals.node } } },
];
