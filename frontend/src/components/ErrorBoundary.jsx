import React from 'react';

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null, errorInfo: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, errorInfo) {
        this.setState({ errorInfo });
        console.error("ErrorBoundary caught an error:", error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="p-8 h-full overflow-auto bg-red-950/20 text-red-400 font-mono text-xs">
                    <h2 className="text-xl font-bold mb-4 text-red-500">React Runtime Crash</h2>
                    <p className="mb-4">An error occurred while rendering the UI.</p>
                    <div className="mb-4">
                        <strong className="block mb-2">Error:</strong>
                        <pre className="bg-red-900/40 p-4 rounded overflow-x-auto">
                            {this.state.error && this.state.error.toString()}
                        </pre>
                    </div>
                    <div>
                        <strong className="block mb-2">Component Stack:</strong>
                        <pre className="bg-red-900/40 p-4 rounded overflow-x-auto">
                            {this.state.errorInfo && this.state.errorInfo.componentStack}
                        </pre>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
