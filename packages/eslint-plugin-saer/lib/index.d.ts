import type { ESLint, Linter } from "eslint";

declare const plugin: ESLint.Plugin & {
  configs: {
    /** Every finding is a warning. The lint command never fails because of Saer. */
    recommended: Linter.Config;
    /** High findings are errors, and so is a file with no current Saer results. */
    strict: Linter.Config;
  };
};

export = plugin;
