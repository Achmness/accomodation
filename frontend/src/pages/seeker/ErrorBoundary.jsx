import { Component } from "react";

// Keeps a render error from blanking a dashboard section. In development this
// most often means the browser is still running an older module; a reload
// loads the current bundle.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <section className="panel" role="alert">
          <h2>This section could not be displayed</h2>
          <p>{this.state.error.message || "An unexpected error occurred."}</p>
          <p>Reload the page to load the latest version.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}
