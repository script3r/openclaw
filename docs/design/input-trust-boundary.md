# Design Document: Input Trust Boundary (ITB)

| Field            | Value         |
| ---------------- | ------------- |
| **Status**       | Draft         |
| **Author**       | Security Team |
| **Created**      | 2026-02-07    |
| **Last Updated** | 2026-02-07    |

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [Problem Statement](#problem-statement)
3. [Goals](#goals)
4. [Proposed Solution](#proposed-solution)
5. [Detailed Design](#detailed-design)
6. [Integration Points](#integration-points)
7. [Future Extensions](#future-extensions)
8. [Open Questions](#open-questions)

---

## Executive Summary

This document proposes a minimal **Input Trust Boundary (ITB)** layer - a centralized interface through which all untrusted input passes before reaching the LLM context.

**Initial implementation**: A simple passthrough (no-op) that establishes the infrastructure at three key integration points. Once in place, we can incrementally add controls without changing integration points.

---

## Problem Statement

Untrusted input enters the LLM context via two distinct paths:

```
PATH 1: User Messages                    PATH 2: Tool Results

User sends message                       Agent calls tool (Bash, Read, etc.)
      │                                        │
      ▼                                        ▼
formatInboundEnvelope()                  Tool executes
      │                                        │
      ▼                                        ▼
Agent receives message                   session-tool-result-guard
      │                                        │
      ▼                                        ▼
LLM Context  ◄─────────────────────────  LLM Context
```

**Current state**: Neither path has a centralized security layer.

**Required**: A single interface that both paths flow through.

---

## Goals

### In Scope (v1)

1. **G1**: Create a single `InputTrustBoundary` interface
2. **G2**: Integrate at all entry points (user messages, thread starters, tool results)
3. **G3**: Initial implementation is passthrough (no behavior change)
4. **G4**: Minimal code footprint

### Out of Scope (v1)

- Pattern detection
- Content transformation/wrapping
- Audit logging
- Configuration options

---

## Proposed Solution

### Architecture

```
┌───────────────────────────────────────────────────────────────────────┐
│                       INPUT TRUST BOUNDARY                            │
│                       src/security/input-trust-boundary.ts            │
├───────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  processUserMessage(text, context) → string                          │
│  processToolResult(message, context) → AgentMessage                  │
│                                                                       │
│  v1: Both return input unchanged (passthrough)                       │
│  Future: Add detection, transformation, blocking                     │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
          ▲                      ▲                        ▲
          │                      │                        │
┌─────────┴─────────┐  ┌─────────┴─────────┐  ┌──────────┴──────────┐
│  User Messages    │  │  Thread Starters  │  │  Tool Results       │
│  + History        │  │                   │  │                     │
│                   │  │  formatThread-    │  │  session-tool-      │
│  formatInbound-   │  │  StarterEnvelope  │  │  result-guard-      │
│  Envelope()       │  │  ()               │  │  wrapper.ts         │
└───────────────────┘  └───────────────────┘  └─────────────────────┘
```

---

## Detailed Design

### Module Structure

```
src/security/
├── external-content.ts              # Existing (unchanged)
├── input-trust-boundary.ts          # NEW: ~80 lines
└── input-trust-boundary.test.ts     # NEW: ~60 lines
```

### Interface

```typescript
// src/security/input-trust-boundary.ts

import type { AgentMessage } from "@mariozechner/pi-agent-core";

/**
 * Context for user message processing.
 */
export interface UserMessageContext {
  /** Channel name (e.g., "Discord", "Slack", "CLI") */
  channel: string;
  /** Sender identifier */
  senderId?: string;
  /** Whether this is a group/channel message */
  isGroup?: boolean;
}

/**
 * Context for tool result processing.
 */
export interface ToolResultContext {
  /** Tool name (e.g., "Bash", "Read", "mcp_custom") */
  toolName?: string;
  /** Tool call ID for correlation */
  toolCallId?: string;
  /** Session key */
  sessionKey?: string;
}

/**
 * Input Trust Boundary - centralized processing for untrusted content.
 *
 * v1: Passthrough implementation. Returns input unchanged.
 * Future: Add detection, transformation, and policy enforcement.
 */
export interface InputTrustBoundary {
  /**
   * Process a user message before it enters agent context.
   *
   * @param text - The user message text
   * @param context - Message metadata
   * @returns Processed text (unchanged in v1)
   */
  processUserMessage(text: string, context: UserMessageContext): string;

  /**
   * Process a tool result before it enters LLM context.
   *
   * @param message - The tool result message
   * @param context - Tool execution metadata
   * @returns Processed message (unchanged in v1)
   */
  processToolResult(message: AgentMessage, context: ToolResultContext): AgentMessage;
}

/**
 * Create an InputTrustBoundary instance.
 */
export function createInputTrustBoundary(): InputTrustBoundary {
  return {
    processUserMessage(text: string, _context: UserMessageContext): string {
      // v1: Passthrough
      return text;
    },

    processToolResult(message: AgentMessage, _context: ToolResultContext): AgentMessage {
      // v1: Passthrough
      return message;
    },
  };
}

// Singleton instance
let globalITB: InputTrustBoundary | null = null;

/**
 * Get the global ITB instance.
 */
export function getInputTrustBoundary(): InputTrustBoundary {
  if (!globalITB) {
    globalITB = createInputTrustBoundary();
  }
  return globalITB;
}

/**
 * Reset the global ITB (for testing).
 */
export function resetInputTrustBoundary(): void {
  globalITB = null;
}
```

---

## Integration Points

### Integration 1: User Messages

**File**: `src/auto-reply/envelope.ts`

**Function**: `formatInboundEnvelope()`

**Change**:

```typescript
import { getInputTrustBoundary } from "../security/input-trust-boundary.js";

export function formatInboundEnvelope(params: {
  channel: string;
  from: string;
  body: string;
  chatType?: string;
  // ... other params
}): string {
  const itb = getInputTrustBoundary();

  // Process user message through ITB
  const processedBody = itb.processUserMessage(params.body, {
    channel: params.channel,
    senderId: params.from,
    isGroup: params.chatType !== "direct",
  });

  const chatType = normalizeChatType(params.chatType);
  const isDirect = !chatType || chatType === "direct";
  const resolvedSender = params.senderLabel?.trim() || resolveSenderLabel(params.sender ?? {});
  const body = !isDirect && resolvedSender ? `${resolvedSender}: ${processedBody}` : processedBody;

  return formatAgentEnvelope({
    channel: params.channel,
    from: params.from,
    timestamp: params.timestamp,
    previousTimestamp: params.previousTimestamp,
    envelope: params.envelope,
    body,
  });
}
```

### Integration 2: Thread Starters

**File**: `src/auto-reply/envelope.ts`

**Function**: `formatThreadStarterEnvelope()`

**Change**:

```typescript
export function formatThreadStarterEnvelope(params: {
  channel: string;
  author?: string;
  timestamp?: number | Date;
  body: string;
  envelope?: EnvelopeFormatOptions;
}): string {
  const itb = getInputTrustBoundary();

  // Process thread starter through ITB
  const processedBody = itb.processUserMessage(params.body, {
    channel: params.channel,
    senderId: params.author,
    isGroup: true, // Thread starters are always in group context
  });

  return formatAgentEnvelope({
    channel: params.channel,
    from: params.author,
    timestamp: params.timestamp,
    envelope: params.envelope,
    body: processedBody,
  });
}
```

### Integration 3: Tool Results

**File**: `src/agents/session-tool-result-guard-wrapper.ts`

**Function**: `guardSessionManager()`

**Change**:

```typescript
import { getInputTrustBoundary } from "../security/input-trust-boundary.js";

export function guardSessionManager(
  sessionManager: SessionManager,
  opts?: {
    agentId?: string;
    sessionKey?: string;
    allowSyntheticToolResults?: boolean;
  },
): GuardedSessionManager {
  if (typeof (sessionManager as GuardedSessionManager).flushPendingToolResults === "function") {
    return sessionManager as GuardedSessionManager;
  }

  const itb = getInputTrustBoundary();
  const hookRunner = getGlobalHookRunner();

  const transform = (
    message: AgentMessage,
    meta: { toolCallId?: string; toolName?: string; isSynthetic?: boolean },
  ) => {
    // Step 1: Process through ITB
    const processed = itb.processToolResult(message, {
      toolName: meta.toolName,
      toolCallId: meta.toolCallId,
      sessionKey: opts?.sessionKey,
    });

    // Step 2: Apply user hooks if present
    if (hookRunner?.hasHooks("tool_result_persist")) {
      const out = hookRunner.runToolResultPersist(
        {
          toolName: meta.toolName,
          toolCallId: meta.toolCallId,
          message: processed,
          isSynthetic: meta.isSynthetic,
        },
        {
          agentId: opts?.agentId,
          sessionKey: opts?.sessionKey,
          toolName: meta.toolName,
          toolCallId: meta.toolCallId,
        },
      );
      return out?.message ?? processed;
    }

    return processed;
  };

  const guard = installSessionToolResultGuard(sessionManager, {
    transformToolResultForPersistence: transform,
    allowSyntheticToolResults: opts?.allowSyntheticToolResults,
  });

  (sessionManager as GuardedSessionManager).flushPendingToolResults = guard.flushPendingToolResults;
  return sessionManager as GuardedSessionManager;
}
```

---

## Testing

### Unit Tests

```typescript
// src/security/input-trust-boundary.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import {
  createInputTrustBoundary,
  getInputTrustBoundary,
  resetInputTrustBoundary,
} from "./input-trust-boundary.js";

describe("InputTrustBoundary", () => {
  beforeEach(() => {
    resetInputTrustBoundary();
  });

  describe("processUserMessage", () => {
    it("should return text unchanged (passthrough)", () => {
      const itb = createInputTrustBoundary();
      const text = "Hello, please help me";

      const result = itb.processUserMessage(text, { channel: "Discord" });

      expect(result).toBe(text);
    });

    it("should handle empty context", () => {
      const itb = createInputTrustBoundary();
      const result = itb.processUserMessage("test", { channel: "" });
      expect(result).toBe("test");
    });
  });

  describe("processToolResult", () => {
    it("should return message unchanged (passthrough)", () => {
      const itb = createInputTrustBoundary();
      const message = {
        role: "toolResult" as const,
        content: "command output",
        toolCallId: "123",
      };

      const result = itb.processToolResult(message, { toolName: "Bash" });

      expect(result).toBe(message);
    });
  });

  describe("getInputTrustBoundary", () => {
    it("should return singleton", () => {
      const itb1 = getInputTrustBoundary();
      const itb2 = getInputTrustBoundary();
      expect(itb1).toBe(itb2);
    });
  });
});
```

---

## Coverage Summary

After implementation, ALL untrusted input will flow through ITB:

| Input Type               | Entry Point                     | ITB Method             |
| ------------------------ | ------------------------------- | ---------------------- |
| User text (Discord)      | `formatInboundEnvelope()`       | `processUserMessage()` |
| User text (Slack)        | `formatInboundEnvelope()`       | `processUserMessage()` |
| User text (Telegram)     | `formatInboundEnvelope()`       | `processUserMessage()` |
| User text (CLI)          | `formatInboundEnvelope()`       | `processUserMessage()` |
| User text (all channels) | `formatInboundEnvelope()`       | `processUserMessage()` |
| **History entries**      | `formatInboundEnvelope()`       | `processUserMessage()` |
| **Thread starters**      | `formatThreadStarterEnvelope()` | `processUserMessage()` |
| Bash output              | `session-tool-result-guard`     | `processToolResult()`  |
| File read content        | `session-tool-result-guard`     | `processToolResult()`  |
| Web fetch response       | `session-tool-result-guard`     | `processToolResult()`  |
| MCP tool response        | `session-tool-result-guard`     | `processToolResult()`  |
| All tool results         | `session-tool-result-guard`     | `processToolResult()`  |

**Note on history entries**: When a message is processed in a group channel, recent messages from the same channel are included as context. These history entries are also formatted via `formatInboundEnvelope()`, so they automatically flow through ITB.

---

## Future Extensions

Once passthrough is in place, add controls incrementally:

### Phase 2: Logging

```typescript
processUserMessage(text, context) {
  console.debug(`[ITB] User message from ${context.channel}: ${text.length} chars`);
  return text;
}
```

### Phase 3: Detection

```typescript
processUserMessage(text, context) {
  const suspicious = detectPatterns(text);
  if (suspicious.length > 0) {
    console.warn(`[ITB] Suspicious patterns: ${suspicious.join(", ")}`);
  }
  return text;
}
```

### Phase 4: Transformation

```typescript
processUserMessage(text, context) {
  return wrapWithSecurityMarkers(text, context);
}
```

---

## Implementation Checklist

- [ ] Create `src/security/input-trust-boundary.ts` (~80 lines)
- [ ] Create `src/security/input-trust-boundary.test.ts` (~60 lines)
- [ ] Modify `src/auto-reply/envelope.ts` - `formatInboundEnvelope()` (~10 lines)
- [ ] Modify `src/auto-reply/envelope.ts` - `formatThreadStarterEnvelope()` (~8 lines)
- [ ] Modify `src/agents/session-tool-result-guard-wrapper.ts` (~15 lines)
- [ ] Run existing tests to verify no regression
- [ ] Add integration test verifying ITB is called

**Total new code**: ~140 lines
**Total modified**: ~33 lines

---

## Summary

This design:

- **Creates one interface** with two methods
- **Integrates at three points** covering all untrusted input:
  1. `formatInboundEnvelope()` - user messages + history
  2. `formatThreadStarterEnvelope()` - thread starters
  3. `guardSessionManager()` - all tool results
- **Changes zero behavior** initially (passthrough)
- **Enables future controls** without touching integration points again
