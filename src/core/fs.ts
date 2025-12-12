import { Glob } from "bun";
import path from "path";

export function discoverFiles(projectRoot: string): string[] {
  const appDir = path.join(projectRoot, "app");

  const glob = new Glob("**/*.{ts,tsx,js,jsx}");
  const files: string[] = [];

  try {
    for (const file of glob.scanSync({ cwd: appDir, absolute: true })) {
      files.push(file);
    }
  } catch (error) {
    return [];
  }

  return files;
}
