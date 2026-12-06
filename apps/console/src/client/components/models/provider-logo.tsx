import type { ModelProviderId } from "../../lib/model-guided-setup";
import { formatModelProviderLabel } from "../../lib/model-resource-presentation";
import { AnthropicLogo } from "./provider-logos/anthropic-logo";
import { GeminiLogo } from "./provider-logos/gemini-logo";
import { OpenAiLogo } from "./provider-logos/openai-logo";

export type ProviderLogoSize = "sm" | "md" | "lg";

function normalizeProviderId(
  provider: ModelProviderId | string,
): ModelProviderId | undefined {
  if (
    provider === "OPENAI" ||
    provider === "ANTHROPIC" ||
    provider === "GOOGLE_GEMINI"
  ) {
    return provider;
  }
  return undefined;
}

export function ProviderLogo(props: {
  readonly provider: ModelProviderId | string;
  readonly size?: ProviderLogoSize;
  readonly className?: string;
  /** When false, adds an accessible label (use when no visible provider name is adjacent). */
  readonly decorative?: boolean;
}) {
  const size = props.size ?? "md";
  const decorative = props.decorative !== false;
  const providerId = normalizeProviderId(props.provider);
  const className = [
    "provider-logo",
    `provider-logo--${size}`,
    providerId === "OPENAI" ? "provider-logo--openai" : undefined,
    props.className,
  ]
    .filter(Boolean)
    .join(" ");

  const mark =
    providerId === "OPENAI" ? (
      <OpenAiLogo className={className} />
    ) : providerId === "ANTHROPIC" ? (
      <AnthropicLogo className={className} />
    ) : providerId === "GOOGLE_GEMINI" ? (
      <GeminiLogo className={className} />
    ) : (
      <span
        className={`${className} provider-logo--fallback`}
        aria-hidden={decorative}
      />
    );

  if (decorative) {
    return mark;
  }

  return (
    <span
      className="provider-logo-wrap"
      role="img"
      aria-label={formatModelProviderLabel(props.provider)}
    >
      {mark}
    </span>
  );
}

/** @deprecated Use ProviderLogo */
export { ProviderLogo as ModelProviderBrandIcon };
