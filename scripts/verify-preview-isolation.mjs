import { validatePreview } from "../src/lib/preview-isolation.mjs";

const env = process.env;
validatePreview(env.NETLIFY === "true" && env.CONTEXT !== "production"
  ? { ...env, CONTEXT: "deploy-preview" }
  : env);
