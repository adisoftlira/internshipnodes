/**
 * CSP-safe toast bridge for the administration dashboard.
 *
 * The supplied dashboard used `sonner`, which injects a <style> element and
 * inline CSS variables at runtime. The production Content-Security-Policy
 * (`style-src 'self' https://fonts.googleapis.com`, no `'unsafe-inline'`)
 * blocks that, and the repository's hosting-security test forbids importing
 * `sonner` from `src/`. This module forwards notifications to the existing
 * class-based ToastProvider in `src/components/ui.tsx` instead.
 */
type ToastOptions = { description?: string };
type ToastHandler = (message: string) => void;

let handler: ToastHandler | null = null;

export function setToastHandler(next: ToastHandler | null) {
  handler = next;
}

function emit(message: string, options?: ToastOptions) {
  const text = options?.description ? `${message} — ${options.description}` : message;
  handler?.(text);
}

export const toast = {
  success: (message: string, options?: ToastOptions) => emit(message, options),
  error: (message: string, options?: ToastOptions) => emit(message, options),
  message: (message: string, options?: ToastOptions) => emit(message, options),
};
