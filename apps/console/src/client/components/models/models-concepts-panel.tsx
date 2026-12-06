export function ModelsConceptsPanel() {
  return (
    <details className="models-v2-concepts-details panel">
      <summary className="models-v2-concepts-summary">
        How AI models work in OSVA
      </summary>
      <p className="muted models-v2-concepts-lead">
        An AI provider gives OSVA access to an AI account. A model configuration
        selects one model from that account. One provider, such as OpenAI
        Production, can support a customer support model and a research model.
      </p>
      <div className="models-v2-concepts-grid">
        <article className="models-v2-concept-card">
          <p className="models-v2-concept-title">AI providers</p>
          <p className="muted">
            Account access for a provider. API keys are encrypted and are not
            shown again after you save them.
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
