/**
 * CSP-safe replacement for the Sonner toaster.
 *
 * Sonner injects a <style> element and inline CSS variables at runtime, which the
 * production Content-Security-Policy (`style-src 'self' https://fonts.googleapis.com`,
 * no `'unsafe-inline'`) blocks. The app already renders class-based toasts through
 * ToastProvider in `src/components/ui.tsx`, so this component intentionally renders
 * nothing while keeping the existing mount point in `App.tsx` stable.
 */
type ToasterProps = {
  position?: string;
};

export function Toaster(_props: ToasterProps) {
  return null;
}
