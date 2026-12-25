import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode; resetKey: string };
type State = { hasError: boolean };

export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidUpdate(previousProps: Props) {
    if (this.state.hasError && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="grid min-h-svh place-items-center bg-background px-5 py-12">
        <section className="w-full max-w-xl rounded-2xl border bg-card p-7 shadow-lg sm:p-10" role="alert">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Page unavailable</p>
          <h1 className="mt-3 text-3xl font-semibold">This page didn’t load.</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Try reloading the page, or return to InternshipNode home. Changes that were not saved before this error may need to be entered again.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button className="button button--primary" type="button" onClick={() => window.location.reload()}>Reload page</button>
            <a className="button button--secondary" href="/">Go to home</a>
          </div>
        </section>
      </main>
    );
  }
}
