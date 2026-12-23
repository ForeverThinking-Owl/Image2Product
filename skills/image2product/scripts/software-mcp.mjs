#!/usr/bin/env node
// First-party repository-local software MCP. Reuse the guarded tool registry.
import {createRuntime} from './runtime.mjs';
import {serve} from './mcp.mjs';
await serve(await createRuntime({softwareOnly:true}))
