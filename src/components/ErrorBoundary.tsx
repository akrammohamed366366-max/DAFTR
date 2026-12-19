import React from 'react';
import { useT } from '../i18n';

interface State {
  hasError: boolean;
}

class ErrorBoundaryInner extends React.Component<
  { children: React.ReactNode; title: string; retryLabel: string },
  State
> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col items-center justify-center p-4 max-w-md mx-auto gap-3">
          <h1 className="text-[18px] font-bold">{this.props.title}</h1>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-4 rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold"
          >
            {this.props.retryLabel}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const ErrorBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useT();
  return (
    <ErrorBoundaryInner title={t.error.title} retryLabel={t.error.retry}>
      {children}
    </ErrorBoundaryInner>
  );
};
