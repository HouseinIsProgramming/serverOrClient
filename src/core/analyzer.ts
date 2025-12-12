import { Project, SourceFile } from "ts-morph";
import path from "path";
import { discoverFiles } from "./fs";
import { existsSync } from "fs";

export type ComponentType = "CLIENT" | "SERVER";

export type ClientSignalType =
  | "hook"
  | "event-handler"
  | "browser-api"
  | "use-client-directive";

export type ServerSignalType =
  | "async-component"
  | "server-only-import"
  | "node-api";

export interface ClientSignal {
  type: ClientSignalType;
  name: string;
  location?: { line: number; column: number };
}

export interface ServerSignal {
  type: ServerSignalType;
  name: string;
  location?: { line: number; column: number };
}

export interface DetectedSignals {
  client: ClientSignal[];
  server: ServerSignal[];
}

export interface FileInfo {
  filePath: string;
  relativePath: string;
  componentType: ComponentType;
  isDirectClient: boolean;
  imports: string[];
  importedBy: string[];
  signals: DetectedSignals;
  hasConflict: boolean;
}

export interface ModuleGraph {
  files: Map<string, FileInfo>;
}

export interface AnalysisResult {
  graph: ModuleGraph;
  errors: AnalysisError[];
}

export interface AnalysisError {
  filePath: string;
  message: string;
  type: "parse" | "import" | "filesystem";
}

function hasUseClientDirective(sourceFile: SourceFile): boolean {
  const fullText = sourceFile.getFullText();
  const lines = fullText.split("\n").slice(0, 5);

  for (const line of lines) {
    const trimmed = line.trim();
    if (
      trimmed === '"use client";' ||
      trimmed === "'use client';" ||
      trimmed === '"use client"' ||
      trimmed === "'use client'"
    ) {
      return true;
    }
    if (trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("/*")) {
      break;
    }
  }

  return false;
}

function resolveImportPath(basePath: string): string | null {
  const extensions = [".tsx", ".ts", ".jsx", ".js"];
  const indexFiles = ["/index.tsx", "/index.ts", "/index.jsx", "/index.js"];

  for (const ext of extensions) {
    const fullPath = basePath + ext;
    if (existsSync(fullPath)) return fullPath;
  }

  for (const indexFile of indexFiles) {
    const fullPath = basePath + indexFile;
    if (existsSync(fullPath)) return fullPath;
  }

  return null;
}

function extractRelativeImports(
  sourceFile: SourceFile,
  projectRoot: string
): string[] {
  const imports = sourceFile.getImportDeclarations();
  const relativeImports: string[] = [];

  for (const importDecl of imports) {
    const moduleSpecifier = importDecl.getModuleSpecifierValue();

    if (moduleSpecifier.startsWith(".")) {
      const sourceDir = path.dirname(sourceFile.getFilePath());
      const basePath = path.resolve(sourceDir, moduleSpecifier);
      const resolvedPath = resolveImportPath(basePath);

      if (resolvedPath) {
        const relativePath = path.relative(projectRoot, resolvedPath);
        relativeImports.push(relativePath);
      }
    }
  }

  return relativeImports;
}

const REACT_HOOKS = new Set([
  "useState",
  "useEffect",
  "useContext",
  "useReducer",
  "useCallback",
  "useMemo",
  "useRef",
  "useImperativeHandle",
  "useLayoutEffect",
  "useDebugValue",
  "useDeferredValue",
  "useTransition",
  "useId",
  "useSyncExternalStore",
  "useInsertionEffect",
  "useOptimistic",
  "use",
  "useActionState",
  "useFormStatus",
]);

function detectReactHooks(sourceFile: SourceFile): ClientSignal[] {
  const signals: ClientSignal[] = [];

  const reactImports = sourceFile
    .getImportDeclarations()
    .filter((imp) => imp.getModuleSpecifierValue() === "react");

  const importedHooks = new Set<string>();
  for (const imp of reactImports) {
    const namedImports = imp.getNamedImports();
    for (const named of namedImports) {
      const name = named.getName();
      if (REACT_HOOKS.has(name)) {
        importedHooks.add(name);
      }
    }
  }

  const found = new Set<string>();
  const callExpressions = sourceFile.getDescendantsOfKind(
    259 as any
  );

  for (const call of callExpressions) {
    const expr = call.getExpression();
    const text = expr.getText();

    if (REACT_HOOKS.has(text) && importedHooks.has(text) && !found.has(text)) {
      found.add(text);
      signals.push({
        type: "hook",
        name: text,
      });
    }
  }

  return signals;
}

const EVENT_HANDLER_PATTERN = /^on[A-Z]/;

function detectEventHandlers(sourceFile: SourceFile): ClientSignal[] {
  const signals: ClientSignal[] = [];
  const found = new Set<string>();

  const jsxElements = [
    ...sourceFile.getDescendantsOfKind(283 as any),
    ...sourceFile.getDescendantsOfKind(282 as any),
  ];

  for (const element of jsxElements) {
    let attributes: any[];

    if ((element as any).getOpeningElement) {
      attributes = (element as any).getOpeningElement().getAttributes();
    } else {
      attributes = (element as any).getAttributes();
    }

    for (const attr of attributes) {
      if ((attr as any).getName) {
        const name = (attr as any).getName();
        if (EVENT_HANDLER_PATTERN.test(name) && !found.has(name)) {
          found.add(name);
          signals.push({
            type: "event-handler",
            name: name,
          });
        }
      }
    }
  }

  return signals;
}

const BROWSER_APIS = new Set([
  "window",
  "document",
  "navigator",
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "crypto",
  "performance",
  "screen",
  "alert",
  "confirm",
  "prompt",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "Worker",
  "requestAnimationFrame",
  "cancelAnimationFrame",
]);

function detectBrowserAPIs(sourceFile: SourceFile): ClientSignal[] {
  const signals: ClientSignal[] = [];
  const found = new Set<string>();

  const identifiers = sourceFile.getDescendantsOfKind(80 as any);

  for (const identifier of identifiers) {
    const name = identifier.getText();

    if (BROWSER_APIS.has(name) && !found.has(name)) {
      const parent = identifier.getParent();

      if (
        parent &&
        ((parent as any).getKind() === 166 ||
          (parent as any).getKind() === 258)
      ) {
        continue;
      }

      found.add(name);
      signals.push({
        type: "browser-api",
        name: name,
      });
    }
  }

  return signals;
}

function detectAsyncComponent(sourceFile: SourceFile): ServerSignal[] {
  const signals: ServerSignal[] = [];

  const functionDecls = [
    ...sourceFile.getDescendantsOfKind(259 as any),
    ...sourceFile.getDescendantsOfKind(217 as any),
    ...sourceFile.getDescendantsOfKind(218 as any),
  ];

  for (const func of functionDecls) {
    if ((func as any).isAsync && (func as any).isAsync()) {
      let isExported = false;

      if ((func as any).isDefaultExport) {
        isExported =
          (func as any).isDefaultExport() || (func as any).isExported();
      } else {
        const parent = func.getParent();
        if (parent && (parent as any).getKind() === 258) {
          const varStatement = parent.getParent()?.getParent();
          if (varStatement && (varStatement as any).getKind() === 240) {
            isExported =
              (varStatement as any).isDefaultExport() ||
              (varStatement as any).isExported();
          }
        }
      }

      if (isExported) {
        signals.push({
          type: "async-component",
          name: "async",
        });
        break;
      }
    }
  }

  return signals;
}

function detectServerOnlyImport(sourceFile: SourceFile): ServerSignal[] {
  const signals: ServerSignal[] = [];

  const imports = sourceFile.getImportDeclarations();

  for (const imp of imports) {
    const moduleSpec = imp.getModuleSpecifierValue();

    if (moduleSpec === "server-only") {
      signals.push({
        type: "server-only-import",
        name: "server-only",
      });
      break;
    }
  }

  return signals;
}

const NODE_APIS = new Set([
  "fs",
  "path",
  "crypto",
  "http",
  "https",
  "net",
  "os",
  "process",
  "stream",
  "buffer",
  "child_process",
  "cluster",
  "dns",
  "events",
  "readline",
  "url",
  "util",
  "zlib",
  "querystring",
  "perf_hooks",
  "worker_threads",
]);

function detectNodeAPIs(sourceFile: SourceFile): ServerSignal[] {
  const signals: ServerSignal[] = [];
  const found = new Set<string>();

  const imports = sourceFile.getImportDeclarations();

  for (const imp of imports) {
    const moduleSpec = imp.getModuleSpecifierValue();

    if (imp.isTypeOnly()) {
      continue;
    }

    if (NODE_APIS.has(moduleSpec)) {
      if (!found.has(moduleSpec)) {
        found.add(moduleSpec);
        signals.push({
          type: "node-api",
          name: moduleSpec,
        });
      }
    }

    if (moduleSpec.startsWith("node:")) {
      const apiName = moduleSpec.slice(5);
      if (NODE_APIS.has(apiName)) {
        if (!found.has(apiName)) {
          found.add(apiName);
          signals.push({
            type: "node-api",
            name: apiName,
          });
        }
      }
    }
  }

  return signals;
}

function detectAllSignals(sourceFile: SourceFile): DetectedSignals {
  const clientSignals: ClientSignal[] = [
    ...detectReactHooks(sourceFile),
    ...detectEventHandlers(sourceFile),
    ...detectBrowserAPIs(sourceFile),
  ];

  if (hasUseClientDirective(sourceFile)) {
    clientSignals.push({
      type: "use-client-directive",
      name: "use client",
    });
  }

  const serverSignals: ServerSignal[] = [
    ...detectAsyncComponent(sourceFile),
    ...detectServerOnlyImport(sourceFile),
    ...detectNodeAPIs(sourceFile),
  ];

  return {
    client: clientSignals,
    server: serverSignals,
  };
}

export function analyzeProject(projectRoot: string): AnalysisResult {
  const errors: AnalysisError[] = [];
  const graph: ModuleGraph = { files: new Map() };

  const tsconfigPath = path.join(projectRoot, "tsconfig.json");
  const project = new Project({
    ...(existsSync(tsconfigPath) && { tsConfigFilePath: tsconfigPath }),
    skipAddingFilesFromTsConfig: true,
  });

  const filePaths = discoverFiles(projectRoot);

  for (const filePath of filePaths) {
    try {
      const sourceFile = project.addSourceFileAtPath(filePath);
      const relativePath = path.relative(projectRoot, filePath);

      const signals = detectAllSignals(sourceFile);
      const imports = extractRelativeImports(sourceFile, projectRoot);

      const hasClientSignals = signals.client.length > 0;
      const hasServerSignals = signals.server.length > 0;
      const hasConflict = hasClientSignals && hasServerSignals;

      const componentType: ComponentType = hasClientSignals
        ? "CLIENT"
        : "SERVER";
      const isDirectClient = signals.client.some(
        (s) => s.type === "use-client-directive"
      );

      const fileInfo: FileInfo = {
        filePath,
        relativePath,
        componentType,
        isDirectClient,
        imports,
        importedBy: [],
        signals,
        hasConflict,
      };

      graph.files.set(relativePath, fileInfo);
    } catch (error) {
      errors.push({
        filePath,
        message: error instanceof Error ? error.message : String(error),
        type: "parse",
      });
    }
  }

  for (const [filePath, fileInfo] of graph.files) {
    for (const importPath of fileInfo.imports) {
      const importedFile = graph.files.get(importPath);
      if (importedFile) {
        importedFile.importedBy.push(filePath);
      }
    }
  }

  return { graph, errors };
}
