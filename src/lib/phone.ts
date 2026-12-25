/** +15125550147 → (512) 555-0147. Anything else is returned as stored. */
export function formatUsPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

/**
 * A US number as typed ("(512) 555-0142", "512.555.0142", "+1 512 555 0142") → +15125550142, or
 * null if it isn't 10 digits (11 with a leading 1). Area and exchange codes can't start with 0
 * or 1 (NANP).
 */
export function parseUsPhone(input: string): string | null {
  if (!/^[\d\s().+-]+$/.test(input)) return null;
  let digits = input.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10 || !/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return `+1${digits}`;
}
