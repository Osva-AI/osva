/**
 * Client-side mirror of Better Auth email/password constraints.
 *
 * OSVA pins Better Auth **1.7.10** in `@osva/adapters-auth`. That release
 * validates password length server-side through Better Auth defaults (minimum
 * eight characters for email/password accounts). OSVA does not add independent
 * complexity rules in the control plane for setup/recovery.
 *
 * Server validation remains authoritative — update this constant only when
 * Better Auth or OSVA adapter configuration changes.
 */
export const HUMAN_PASSWORD_POLICY_SOURCE = "better-auth@1.7.10";
export const HUMAN_PASSWORD_MIN_LENGTH = 8;

export interface PasswordRequirementStatus {
  readonly id: string;
  readonly label: string;
  readonly met: boolean;
}

export function evaluatePasswordRequirements(
  password: string,
): readonly PasswordRequirementStatus[] {
  return [
    {
      id: "min-length",
      label: `At least ${String(HUMAN_PASSWORD_MIN_LENGTH)} characters`,
      met: password.length >= HUMAN_PASSWORD_MIN_LENGTH,
    },
  ];
}

export function passwordMeetsPolicy(password: string): boolean {
  return password.length >= HUMAN_PASSWORD_MIN_LENGTH;
}
