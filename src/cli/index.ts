#!/usr/bin/env bun

import { analyzeProject, type AnalysisResult } from "../core/analyzer";
import path from "path";

function printResults(result: AnalysisResult) {
  const files = Array.from(result.graph.files.values());

  files.sort((a, b) => {
    if (a.componentType !== b.componentType) {
      return a.componentType === "CLIENT" ? -1 : 1;
    }
    return a.relativePath.localeCompare(b.relativePath);
  });

  console.log("Analysis Results:");
  console.log("─".repeat(80));

  for (const file of files) {
    const type = file.componentType.padEnd(6);
    let output = `${type}  ${file.relativePath}`;

    const signalParts: string[] = [];

    const hooks = file.signals.client
      .filter((s) => s.type === "hook")
      .map((s) => s.name);

    const events = file.signals.client
      .filter((s) => s.type === "event-handler")
      .map((s) => s.name);

    const browserAPIs = file.signals.client
      .filter((s) => s.type === "browser-api")
      .map((s) => s.name);

    if (hooks.length > 0) {
      signalParts.push(`hooks: ${hooks.join(", ")}`);
    }
    if (events.length > 0) {
      signalParts.push(`events: ${events.join(", ")}`);
    }
    if (browserAPIs.length > 0) {
      signalParts.push(`browser: ${browserAPIs.join(", ")}`);
    }
    if (file.isDirectClient) {
      signalParts.push(`'use client'`);
    }

    const asyncComp = file.signals.server.some(
      (s) => s.type === "async-component"
    );
    const serverOnly = file.signals.server.some(
      (s) => s.type === "server-only-import"
    );
    const nodeAPIs = file.signals.server
      .filter((s) => s.type === "node-api")
      .map((s) => s.name);

    if (asyncComp) {
      signalParts.push("async component");
    }
    if (serverOnly) {
      signalParts.push("'server-only'");
    }
    if (nodeAPIs.length > 0) {
      signalParts.push(`node: ${nodeAPIs.join(", ")}`);
    }

    const importsClient = file.imports.some((imp) => {
      const imported = result.graph.files.get(imp);
      return imported?.componentType === "CLIENT";
    });

    if (!file.isDirectClient && importsClient && signalParts.length === 0) {
      signalParts.push("imports client component");
    }

    if (signalParts.length > 0) {
      output += `  (${signalParts.join(", ")})`;
    }

    if (file.hasConflict) {
      output += "  [!!! CONFLICT !!!]";
    }

    console.log(output);
  }
}

function main() {
  const args = process.argv.slice(2);
  const projectRoot = args[0] ? path.resolve(args[0]) : process.cwd();

  console.log(`Analyzing project at: ${projectRoot}\n`);

  const result = analyzeProject(projectRoot);

  if (result.errors.length > 0) {
    console.error("Errors encountered:");
    for (const error of result.errors) {
      console.error(`  ${error.filePath}: ${error.message}`);
    }
    console.error("");
  }

  if (result.graph.files.size === 0) {
    console.log("No files found in app/ directory");
    return;
  }

  printResults(result);
}

main();
