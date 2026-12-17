const SECRET_KEY = /code|token|password|secret|authorization|cookie/i;

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (SECRET_KEY.test(key) && key !== "code_format" && key !== "code_arm_required") {
        output[key] = inner === undefined || inner === null || inner === "" ? inner : "[redacted]";
      } else {
        output[key] = redact(inner);
      }
    }
    return output;
  }
  return value;
}
