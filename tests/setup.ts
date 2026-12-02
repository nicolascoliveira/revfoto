import fs from "node:fs";
import path from "node:path";

function loadEnvFileIfExists(filename: string): void {
  const fullPath = path.resolve(process.cwd(), filename);
  if (!fs.existsSync(fullPath)) return;

  const content = fs.readFileSync(fullPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFileIfExists(".env");
loadEnvFileIfExists(".env.local");

// Isola a suíte de testes do container local da Evolution API (testes configuram vi.stubEnv quando necessário)
process.env.EVOLUTION_API_URL = "https://evolution.seudominio.com.br";
process.env.EVOLUTION_GLOBAL_API_KEY = "sua-global-api-key-evolution";
process.env.MERCADOPAGO_ACCESS_TOKEN = "";

if (!process.env.ENCRYPTION_KEY) {
  process.env.ENCRYPTION_KEY = "fotogem_test_encryption_key_32_bytes!!";
}

