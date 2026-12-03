import { useState } from "react";

import { AuthCompactBrandLockup, AuthLayout } from "./auth-layout";
import { AuthFormHeader } from "./auth-form-header";
import { Button } from "../ui/button";
import { InlineMessage } from "../ui/inline-message";

export function MembershipsErrorPanel(props: {
  readonly onRetry: () => Promise<unknown>;
}) {
  const [retrying, setRetrying] = useState(false);

  return (
    <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
      <div className="auth-form-panel">
        <AuthFormHeader
          title="Could not load workspaces"
          description="Your session is active, but workspace memberships could not be retrieved."
        />
        <InlineMessage tone="warning">
          This may be a temporary control-plane issue. Retry before assuming you
          have no workspace access.
        </InlineMessage>
        <Button
          type="button"
          variant="primary"
          className="auth-form-submit"
          loading={retrying}
          onClick={() => {
            setRetrying(true);
            void props.onRetry().finally(() => {
              setRetrying(false);
            });
          }}
        >
          Retry
        </Button>
      </div>
    </AuthLayout>
  );
}
