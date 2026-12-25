import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    // If a chunk failed to load (after a new Vercel deployment), auto-reload ONCE
    if (error && (error.name === 'TypeError' || error.message?.includes('dynamically imported module') || error.message?.includes('Loading chunk'))) {
      const lastReload = sessionStorage.getItem('last_chunk_reload');
      const now = Date.now();
      if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
        sessionStorage.setItem('last_chunk_reload', now.toString());
        window.location.reload();
        return { hasError: false, error: null };
      }
    }
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught an uncaught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center p-6 text-center">
          <h2 className="text-2xl font-black tracking-tight mb-2 text-white">Something went wrong</h2>
          <p className="text-sm text-gray-400 mb-6 max-w-md">
            The page encountered a temporary display issue. Refreshing usually fixes it right away.
          </p>
          {import.meta.env.DEV && this.state.error && (
            <pre className="bg-white/[0.04] border border-red-500/30 text-red-300 p-4 rounded-xl text-xs text-left max-w-2xl overflow-auto mb-6 max-h-60 w-full font-mono">
              {this.state.error.toString()}
              {"\n"}
              {this.state.error.stack}
            </pre>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="min-h-11 px-6 py-2.5 bg-white hover:bg-gray-200 text-black font-bold text-sm rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              Refresh Page
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.assign('/');
              }}
              className="min-h-11 px-6 py-2.5 bg-white/10 hover:bg-white/20 border border-white/15 text-white font-semibold text-sm rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              Go Home
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
