export function ModelsConceptsPanel() {
  return (
    <details className="models-v2-concepts-details panel">
      <summary className="models-v2-concepts-summary">
        How AI models work in OSVA
      </summary>
      <p className="muted models-v2-concepts-lead">
        Provider connections store how OSVA reaches an AI service. Models store
        the model identifier and which connection configuration to use. Agent
        Studio binds a specific model configuration version when you publish.
      </p>
      <div className="models-v2-concepts-grid">
        <article className="models-v2-concept-card">
          <p className="models-v2-concept-title">Provider connections</p>
          <p className="muted">
            Workspace-owned endpoints and secret references. Credentials are
            never shown after save.
          </p>
        </article>
        <article className="models-v2-concept-card">
          <p className="models-v2-concept-title">Models</p>
          <p className="muted">
            Reusable names and model identifiers with version history. Updating
            a configuration creates a new version without changing agents
            already pinned to an earlier one.
          </p>
        </article>
      </div>
    </details>
  );
}
