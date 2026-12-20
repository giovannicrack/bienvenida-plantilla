// Copia el esquema (fuente: src/lib/db/schema.ts) a supabase/schema.sql
import fs from "node:fs";
import path from "node:path";
import { SCHEMA_SQL } from "../src/lib/db/schema";

const out = path.join(__dirname, "..", "supabase", "schema.sql");
fs.writeFileSync(out, SCHEMA_SQL);
console.log("✔ supabase/schema.sql actualizado");
