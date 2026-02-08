/**
 * Input Trust Boundary (ITB) - Centralized security layer for untrusted content.
 *
 * This module provides a single interface through which all untrusted input
 * passes before reaching the LLM context. It serves as the integration point
 * for security controls such as detection, transformation, and policy enforcement.
 *
 * v1: Passthrough implementation - returns input unchanged.
 * Future versions will add detection, transformation, and blocking capabilities.
 */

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
 * Input Trust Boundary interface.
 *
 * All untrusted content flows through this interface before entering LLM context.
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
  processToolResult<T>(message: T, context: ToolResultContext): T;
}

/**
 * Create an InputTrustBoundary instance.
 *
 * @returns A new ITB instance
 */
export function createInputTrustBoundary(): InputTrustBoundary {
  return {
    processUserMessage(text: string, _context: UserMessageContext): string {
      // v1: Passthrough - no transformation
      // Future: Add detection, wrapping, policy enforcement
      return text;
    },

    processToolResult<T>(message: T, _context: ToolResultContext): T {
      // v1: Passthrough - no transformation
      // Future: Add detection, wrapping, policy enforcement
      return message;
    },
  };
}

// Singleton instance
let globalITB: InputTrustBoundary | null = null;

/**
 * Get the global ITB instance (singleton).
 *
 * @returns The global ITB instance
 */
export function getInputTrustBoundary(): InputTrustBoundary {
  if (!globalITB) {
    globalITB = createInputTrustBoundary();
  }
  return globalITB;
}

/**
 * Reset the global ITB instance.
 * Primarily used for testing.
 */
export function resetInputTrustBoundary(): void {
  globalITB = null;
}
