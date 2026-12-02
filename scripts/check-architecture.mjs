#!/usr/bin/env node
/**
 * Validador estático de fronteiras arquiteturais (api / impl + ratchet legado).
 *
 * Regras principais (Vibe Coding Correto — Passo 3):
 *  1. src/modules/<dominio>/impl/** NÃO importa src/modules/<outro>/impl/**
 *  2. src/modules/<dominio>/api/**  NÃO importa src/modules/<outro>/api/**
 *  3. src/modules/<dominio>/api/**  NÃO importa nenhum impl, service, worker, app ou infra/I/O
 *  4. Todo código dentro de src/modules/<dominio>/ deve estar em api/ ou impl/
 *  5. Zero ciclos de importação dentro de src/modules/**
 *  6. Ratchet legado: bloqueia novos acoplamentos em components->services, services->services,
 *     lib->services e app->workers fora do registro declarativo em architecture-exceptions.json
 *
 * Uso:
 *   node scripts/check-architecture.mjs
 *   node scripts/check-architecture.mjs --json
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import ts from "typescript";

const ROOT_DIR = process.cwd();
const SRC_DIR = path.join(ROOT_DIR, "src");
const EXCEPTIONS_PATH = path.join(ROOT_DIR, "architecture-exceptions.json");
const OUTPUT_JSON = process.argv.includes("--json");

const CODE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

const FORBIDDEN_EXTERNAL_PACKAGES_IN_API = [
  "@aws-sdk/",
  "bullmq",
  "ioredis",
  "sharp",
  "bcryptjs",
  "next/server",
  "next/headers",
  "next-auth",
  "node:",
  "fs",
  "path",
  "crypto",
  "child_process",
  "net",
  "tls",
  "http",
  "https",
];

const FORBIDDEN_INFRA_LIBS_IN_API = new Set([
  "src/lib/db.ts",
  "src/lib/r2.ts",
  "src/lib/queues.ts",
  "src/lib/asaas.ts",
  "src/lib/mercadopago.ts",
  "src/lib/evolution.ts",
  "src/lib/resend.ts",
  "src/lib/crypto.ts",
  "src/lib/auth-session.ts",
  "src/lib/auth-credentials.ts",
  "src/lib/idempotency.ts",
  "src/lib/rate-limit.ts",
  "src/lib/request-meta.ts",
  "src/lib/totp.ts",
  "src/lib/password-reset.ts",
  "src/lib/notification-processor.ts",
  "src/lib/webhook-queue.ts",
  "src/lib/whatsapp-queue.ts",
  "src/lib/public-gallery.ts",
  "src/lib/proposal-contract.ts",
  "src/lib/payments/asaas-provider.ts",
  "src/lib/payments/mercadopago-provider.ts",
  "src/lib/payments/factory.ts",
]);

function toPosixRel(absPath) {
  return path.relative(ROOT_DIR, absPath).replace(/\\/g, "/");
}

function loadExceptionsConfig() {
  if (!fs.existsSync(EXCEPTIONS_PATH)) {
    return {
      rules: { allowPrismaTypeOnlyInApi: true },
      exceptions: [],
    };
  }
  const raw = fs.readFileSync(EXCEPTIONS_PATH, "utf8");
  const parsed = JSON.parse(raw);
  return {
    rules: {
      allowPrismaTypeOnlyInApi: parsed?.rules?.allowPrismaTypeOnlyInApi ?? true,
    },
    exceptions: Array.isArray(parsed?.exceptions) ? parsed.exceptions : [],
  };
}

function collectSourceFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|mts|cts)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function classifyFile(relPath) {
  if (relPath.startsWith("src/modules/")) {
    const parts = relPath.split("/");
    // src / modules / <domain> / <sublayer> / ...
    const domain = parts[2] ?? null;
    const sublayer = parts[3] ?? null;
    if (domain && sublayer === "api") {
      return { layer: "module-api", domain };
    }
    if (domain && sublayer === "impl") {
      return { layer: "module-impl", domain };
    }
    return { layer: "module-invalid", domain };
  }
  if (relPath.startsWith("src/components/ui/")) {
    return { layer: "ui-primitive", domain: null };
  }
  if (relPath.startsWith("src/components/")) {
    return { layer: "legacy-component", domain: null };
  }
  if (relPath.startsWith("src/services/")) {
    return { layer: "legacy-service", domain: null };
  }
  if (relPath.startsWith("src/lib/")) {
    return { layer: "legacy-lib", domain: null };
  }
  if (relPath.startsWith("src/workers/")) {
    return { layer: "worker", domain: null };
  }
  if (relPath.startsWith("src/app/")) {
    return { layer: "app", domain: null };
  }
  return { layer: "root", domain: null };
}

function resolveCandidateFile(basePath) {
  if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
    return toPosixRel(basePath);
  }
  for (const ext of CODE_EXTENSIONS) {
    const withExt = `${basePath}${ext}`;
    if (fs.existsSync(withExt) && fs.statSync(withExt).isFile()) {
      return toPosixRel(withExt);
    }
  }
  if (fs.existsSync(basePath) && fs.statSync(basePath).isDirectory()) {
    for (const ext of CODE_EXTENSIONS) {
      const indexFile = path.join(basePath, `index${ext}`);
      if (fs.existsSync(indexFile) && fs.statSync(indexFile).isFile()) {
        return toPosixRel(indexFile);
      }
    }
  }
  return null;
}

function resolveImportTarget(fromAbsPath, specifier) {
  if (specifier.startsWith("@/")) {
    const absCandidate = path.join(SRC_DIR, specifier.slice(2));
    const resolved = resolveCandidateFile(absCandidate);
    return {
      kind: "internal",
      specifier,
      targetPath: resolved ?? `src/${specifier.slice(2)}`,
    };
  }
  if (specifier.startsWith(".")) {
    const absCandidate = path.resolve(path.dirname(fromAbsPath), specifier);
    const resolved = resolveCandidateFile(absCandidate);
    return {
      kind: "internal",
      specifier,
      targetPath: resolved ?? toPosixRel(absCandidate),
    };
  }
  return {
    kind: "external",
    specifier,
    targetPath: specifier,
  };
}

function isTypeOnlyImportDeclaration(node) {
  const clause = node.importClause;
  if (!clause) return false; // side-effect import `import "x"`
  if (clause.isTypeOnly) return true;
  if (clause.name) return false; // default runtime import
  if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
    return (
      clause.namedBindings.elements.length > 0 &&
      clause.namedBindings.elements.every((el) => el.isTypeOnly)
    );
  }
  return false;
}

function isTypeOnlyExportDeclaration(node) {
  if (node.isTypeOnly) return true;
  if (node.exportClause && ts.isNamedExports(node.exportClause)) {
    return (
      node.exportClause.elements.length > 0 &&
      node.exportClause.elements.every((el) => el.isTypeOnly)
    );
  }
  return false;
}

function extractImports(absPath) {
  const sourceText = fs.readFileSync(absPath, "utf8");
  const scriptKind = absPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    absPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKind
  );

  const imports = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      imports.push({
        specifier: node.moduleSpecifier.text,
        isTypeOnly: isTypeOnlyImportDeclaration(node),
        line: line + 1,
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      imports.push({
        specifier: node.moduleSpecifier.text,
        isTypeOnly: isTypeOnlyExportDeclaration(node),
        line: line + 1,
      });
    } else if (ts.isCallExpression(node)) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire =
        ts.isIdentifier(node.expression) && node.expression.text === "require";
      if ((isDynamicImport || isRequire) && node.arguments.length >= 1) {
        const firstArg = node.arguments[0];
        if (ts.isStringLiteral(firstArg)) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
          imports.push({
            specifier: firstArg.text,
            isTypeOnly: false,
            line: line + 1,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return imports;
}

function isForbiddenExternalForApi(specifier, isTypeOnly, rules) {
  if (specifier === "@prisma/client" || specifier.startsWith("@prisma/client/")) {
    return !(rules.allowPrismaTypeOnlyInApi && isTypeOnly);
  }
  return FORBIDDEN_EXTERNAL_PACKAGES_IN_API.some(
    (prefix) => specifier === prefix || specifier.startsWith(`${prefix}/`) || (prefix.endsWith("/") && specifier.startsWith(prefix))
  );
}

function evaluateEdge(fromRel, fromClass, imp, resolved, rules) {
  if (resolved.kind === "external") {
    if (
      fromClass.layer === "module-api" &&
      isForbiddenExternalForApi(resolved.specifier, imp.isTypeOnly, rules)
    ) {
      return {
        rule: "FORBIDDEN_API_INFRA",
        from: fromRel,
        to: resolved.specifier,
        line: imp.line,
        message: `Camada api (${fromClass.domain}) não pode importar dependência de infraestrutura "${resolved.specifier}".`,
      };
    }
    return null;
  }

  const toRel = resolved.targetPath;
  if (toRel === fromRel) return null;
  const toClass = classifyFile(toRel);

  // 1. impl -> outro impl
  if (
    fromClass.layer === "module-impl" &&
    toClass.layer === "module-impl" &&
    fromClass.domain !== toClass.domain
  ) {
    return {
      rule: "FORBIDDEN_IMPL_TO_IMPL",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Módulo impl "${fromClass.domain}" não pode importar impl de "${toClass.domain}". Consuma apenas src/modules/${toClass.domain}/api.`,
    };
  }

  // 2. api -> outro api
  if (
    fromClass.layer === "module-api" &&
    toClass.layer === "module-api" &&
    fromClass.domain !== toClass.domain
  ) {
    return {
      rule: "FORBIDDEN_API_TO_API",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Módulo api "${fromClass.domain}" não pode importar api de "${toClass.domain}". Integração entre domínios pertence a impl.`,
    };
  }

  // 3. api -> qualquer impl / service / worker / app / componente
  if (
    fromClass.layer === "module-api" &&
    (toClass.layer === "module-impl" ||
      toClass.layer === "legacy-service" ||
      toClass.layer === "worker" ||
      toClass.layer === "app" ||
      toClass.layer === "legacy-component" ||
      toClass.layer === "ui-primitive")
  ) {
    return {
      rule: "FORBIDDEN_API_TO_IMPL",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Camada api "${fromClass.domain}" não pode importar camada concreta "${toRel}".`,
    };
  }

  // 4. api -> lib de infraestrutura/IO
  if (fromClass.layer === "module-api" && FORBIDDEN_INFRA_LIBS_IN_API.has(toRel)) {
    return {
      rule: "FORBIDDEN_API_INFRA",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Camada api "${fromClass.domain}" não pode importar infraestrutura/I/O "${toRel}".`,
    };
  }

  // 5. Primitivos UI não podem depender de impl, services, workers ou app
  if (
    fromClass.layer === "ui-primitive" &&
    (toClass.layer === "module-impl" ||
      toClass.layer === "legacy-service" ||
      toClass.layer === "worker" ||
      toClass.layer === "app")
  ) {
    return {
      rule: "FORBIDDEN_UI_PRIMITIVE_DEP",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Primitivo UI "${fromRel}" não pode depender de "${toRel}".`,
    };
  }

  // 6. shared/lib não pode depender de module-impl
  if (fromClass.layer === "legacy-lib" && toClass.layer === "module-impl") {
    return {
      rule: "FORBIDDEN_SHARED_TO_IMPL",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Biblioteca compartilhada "${fromRel}" não pode importar implementação modular "${toRel}".`,
    };
  }

  // 7. Ratchet do legado: impede crescimento de acoplamentos antigos fora de architecture-exceptions.json
  if (fromClass.layer === "legacy-service" && toClass.layer === "legacy-service") {
    return {
      rule: "FORBIDDEN_LEGACY_COUPLING",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Novo acoplamento legado service->service bloqueado (${fromRel} -> ${toRel}). Extraia contratos em src/modules/<dominio>/api.`,
    };
  }

  if (fromClass.layer === "legacy-lib" && toClass.layer === "legacy-service") {
    return {
      rule: "FORBIDDEN_LEGACY_COUPLING",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Novo acoplamento legado lib->service bloqueado (${fromRel} -> ${toRel}).`,
    };
  }

  if (
    fromClass.layer === "legacy-component" &&
    (toClass.layer === "legacy-service" || toClass.layer === "worker")
  ) {
    return {
      rule: "FORBIDDEN_LEGACY_COUPLING",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Novo acoplamento legado component->service/worker bloqueado (${fromRel} -> ${toRel}). Consuma tipos de src/modules/<dominio>/api.`,
    };
  }

  if (fromClass.layer === "app" && toClass.layer === "worker") {
    return {
      rule: "FORBIDDEN_LEGACY_COUPLING",
      from: fromRel,
      to: toRel,
      line: imp.line,
      message: `Rota/página app não deve importar worker diretamente (${fromRel} -> ${toRel}). Enfileire via fila ou impl do módulo.`,
    };
  }

  return null;
}

function detectModuleCycles(moduleGraph) {
  const visited = new Set();
  const stack = new Set();
  const pathStack = [];
  const cycles = [];
  const seenSignatures = new Set();

  function dfs(node) {
    visited.add(node);
    stack.add(node);
    pathStack.push(node);

    const neighbors = moduleGraph.get(node) ?? [];
    for (const next of neighbors) {
      if (!moduleGraph.has(next)) continue;
      if (!visited.has(next)) {
        dfs(next);
      } else if (stack.has(next)) {
        const idx = pathStack.indexOf(next);
        const cyclePath = [...pathStack.slice(idx), next];
        const sig = [...cyclePath.slice(0, -1)].sort().join("|");
        if (!seenSignatures.has(sig)) {
          seenSignatures.add(sig);
          cycles.push(cyclePath);
        }
      }
    }

    pathStack.pop();
    stack.delete(node);
  }

  for (const node of moduleGraph.keys()) {
    if (!visited.has(node)) dfs(node);
  }
  return cycles;
}

function main() {
  const config = loadExceptionsConfig();
  const files = collectSourceFiles(SRC_DIR);

  const exceptionKey = (rule, from, to) => `${rule}::${from}::${to}`;
  const exceptionMap = new Map();
  for (const exc of config.exceptions) {
    exceptionMap.set(exceptionKey(exc.rule, exc.from, exc.to), {
      ...exc,
      used: false,
    });
  }

  const violations = [];
  const matchedExceptions = [];
  const moduleGraph = new Map();
  let totalImportsChecked = 0;

  for (const absPath of files) {
    const fromRel = toPosixRel(absPath);
    const fromClass = classifyFile(fromRel);

    if (fromClass.layer === "module-invalid") {
      violations.push({
        rule: "INVALID_MODULE_LAYOUT",
        from: fromRel,
        to: "(layout)",
        line: 1,
        message: `Arquivo em src/modules/ fora da estrutura obrigatória src/modules/<dominio>/{api,impl}/: ${fromRel}`,
      });
      continue;
    }

    const imports = extractImports(absPath);
    if (fromClass.layer === "module-api" || fromClass.layer === "module-impl") {
      if (!moduleGraph.has(fromRel)) moduleGraph.set(fromRel, []);
    }

    for (const imp of imports) {
      totalImportsChecked += 1;
      const resolved = resolveImportTarget(absPath, imp.specifier);

      if (
        (fromClass.layer === "module-api" || fromClass.layer === "module-impl") &&
        resolved.kind === "internal" &&
        resolved.targetPath.startsWith("src/modules/")
      ) {
        moduleGraph.get(fromRel).push(resolved.targetPath);
      }

      const violation = evaluateEdge(fromRel, fromClass, imp, resolved, config.rules);
      if (!violation) continue;

      const key = exceptionKey(violation.rule, violation.from, violation.to);
      const exc = exceptionMap.get(key);
      if (exc) {
        exc.used = true;
        matchedExceptions.push(violation);
      } else {
        violations.push(violation);
      }
    }
  }

  // Checa ciclos dentro de src/modules/**
  const cycles = detectModuleCycles(moduleGraph);
  for (const cycle of cycles) {
    violations.push({
      rule: "FORBIDDEN_MODULE_CYCLE",
      from: cycle[0],
      to: cycle[cycle.length - 1],
      line: 1,
      message: `Dependência cíclica detectada em src/modules/: ${cycle.join(" -> ")}`,
    });
  }

  // Exceções obsoletas (já resolvidas no código, mas ainda declaradas no JSON)
  const staleExceptions = [];
  for (const exc of exceptionMap.values()) {
    if (!exc.used) {
      staleExceptions.push(exc);
    }
  }

  const ok = violations.length === 0 && staleExceptions.length === 0;

  if (OUTPUT_JSON) {
    console.log(
      JSON.stringify(
        {
          ok,
          filesScanned: files.length,
          importsChecked: totalImportsChecked,
          activeExceptions: matchedExceptions.length,
          staleExceptions,
          violations,
        },
        null,
        2
      )
    );
  } else {
    console.log(
      `[check-architecture] Arquivos: ${files.length} | Imports verificados: ${totalImportsChecked} | Exceções legadas ativas: ${matchedExceptions.length}/${config.exceptions.length}`
    );

    if (violations.length > 0) {
      console.error(`\n❌ ${violations.length} violação(ões) arquitetural(is) encontrada(s):`);
      for (const v of violations) {
        console.error(`  - [${v.rule}] ${v.from}:${v.line} -> ${v.to}`);
        console.error(`    ${v.message}`);
      }
    }

    if (staleExceptions.length > 0) {
      console.error(
        `\n⚠️  ${staleExceptions.length} exceção(ões) obsoleta(s) em architecture-exceptions.json (remova-as para manter a dívida limpa):`
      );
      for (const s of staleExceptions) {
        console.error(`  - [${s.rule}] ${s.from} -> ${s.to}`);
      }
    }

    if (ok) {
      console.log("✅ Fronteiras modulares (api / impl) e ratchet de legado íntegros.");
    }
  }

  process.exit(ok ? 0 : 1);
}

main();
