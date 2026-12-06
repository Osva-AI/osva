import { useEffect, useRef, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router-dom";

export function useModelDetailSectionFocus(): {
  readonly usageSectionRef: RefObject<HTMLElement | null>;
  readonly managementSectionRef: RefObject<HTMLElement | null>;
  readonly focusUsageSection: () => void;
  readonly focusManagementSection: () => void;
} {
  const location = useLocation();
  const navigate = useNavigate();
  const usageSectionRef = useRef<HTMLElement | null>(null);
  const managementSectionRef = useRef<HTMLElement | null>(null);
  const focusNonceRef = useRef(0);

  function scrollAndFocus(
    element: HTMLElement | null,
    hash: "#usage" | "#manage",
  ): void {
    focusNonceRef.current += 1;
    const nonce = focusNonceRef.current;
    if (location.hash === hash && location.search.length === 0) {
      const next = `${location.pathname}${location.search}${hash}?focus=${String(nonce)}`;
      void navigate(next, { replace: true });
    } else {
      void navigate(`${location.pathname}${location.search}${hash}`, {
        replace: false,
      });
    }
    if (element === null) {
      return;
    }
    requestAnimationFrame(() => {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
      if (!element.hasAttribute("tabindex")) {
        element.tabIndex = -1;
      }
      element.focus({ preventScroll: true });
    });
  }

  function focusUsageSection(): void {
    scrollAndFocus(usageSectionRef.current, "#usage");
  }

  function focusManagementSection(): void {
    scrollAndFocus(managementSectionRef.current, "#manage");
  }

  useEffect(() => {
    if (location.hash !== "#usage" && location.hash !== "#manage") {
      return;
    }
    const element =
      location.hash === "#usage"
        ? usageSectionRef.current
        : managementSectionRef.current;
    if (element === null) {
      return;
    }
    requestAnimationFrame(() => {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
      if (!element.hasAttribute("tabindex")) {
        element.tabIndex = -1;
      }
      element.focus({ preventScroll: true });
    });
  }, [location.hash, location.search]);

  return {
    usageSectionRef,
    managementSectionRef,
    focusUsageSection,
    focusManagementSection,
  };
}
