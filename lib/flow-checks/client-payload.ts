// SOP: coaching only, never generate submission text

export function clientSafeFlowChecksPayload<T extends Record<string, unknown>>(payload: T): T {
  const copy = { ...payload };
  for (const key of Object.keys(copy)) {
    if (/analysis|ghost|hidden|structure|intents|rawFlags|internal/i.test(key)) delete copy[key];
  }
  return copy;
}