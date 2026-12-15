/**
 * `messages` prop merge. STUB from C2a (the consumer's file, owned by T1): T1 replaces the body
 * (string values only; anything else is ignored with `message_invalid`).
 */
import type { MergeMessages } from "../internal/contracts.ts";

/** Stub: the locale's messages unchanged. */
export const mergeMessages: MergeMessages = (base) => ({ messages: base, diagnostics: [] });
