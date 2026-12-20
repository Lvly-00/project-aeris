export function getApiErrorMessage(err: any, fallback: string): string {
  const data = err?.response?.data;
  if (!data) return fallback;
  if (typeof data === 'string' && data.trim()) return data;
  if (typeof data.detail === 'string' && data.detail.trim()) return data.detail;
  if (Array.isArray(data.detail) && data.detail.length > 0 && typeof data.detail[0] === 'string') {
    return data.detail[0];
  }

  // DRF serializer field errors: { field_name: ["msg", ...] }
  if (typeof data === 'object') {
    for (const key of Object.keys(data)) {
      const val = (data as Record<string, unknown>)[key];
      if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'string') return val[0];
      if (typeof val === 'string' && val.trim()) return val;
    }
  }

  return fallback;
}
