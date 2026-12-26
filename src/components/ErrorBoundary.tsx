import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[bitmaps.app ErrorBoundary]', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="error-boundary-screen" role="alert">
        <div className="error-boundary-box">
          <div className="error-boundary-head">
            <span>{this.props.fallbackTitle ?? 'Display Error'}</span>
          </div>
          <div className="error-boundary-body">
            <p>{this.state.message}</p>
            <div className="action-row">
              {this.props.onReset && (
                <button type="button" className="btn btn-primary btn-sm" onClick={this.handleReset}>
                  Return to Map
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => window.location.assign('/')}
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
