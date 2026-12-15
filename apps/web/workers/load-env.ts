import { config } from "dotenv";

// Imported first by workers/index.ts: ES module imports run before the
// importing module's body, so .env.local has to load in a module of its own
// to be in place before any other module reads process.env.
config({ path: ".env.local", quiet: true });
