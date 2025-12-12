# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Bun-based TypeScript project using ts-morph for TypeScript AST manipulation.

## Commands

```bash
# Install dependencies
bun install

# Run main entry point
bun index.ts

# Run with hot reload
bun --hot index.ts

# Type check
bunx tsc --noEmit
```

## Architecture

- **Runtime**: Bun (not Node.js)
- **Entry point**: `index.ts`
- **Key dependency**: `ts-morph` - TypeScript compiler API wrapper for AST analysis/manipulation
- **Module system**: ESM (`"type": "module"` in package.json)
- **TypeScript config**: Strict mode enabled with bundler module resolution

## TypeScript Configuration

Project uses strict TypeScript settings:
- `strict: true` - all strict checks enabled
- `noUncheckedIndexedAccess: true` - array/object access returns `T | undefined`
- `noFallthroughCasesInSwitch: true`
- `noImplicitOverride: true`
- Unused locals/parameters checking disabled by default
